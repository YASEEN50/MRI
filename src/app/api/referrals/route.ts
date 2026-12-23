import { NextRequest } from 'next/server'
import { Role, ApprovalStatus, ReferralStatus, ReferralTargetType, Prisma } from '@prisma/client'
import { requireAuth } from '@/infrastructure/auth/providers/role-guard'
import { ok, created, fromAppError, serverError, fail } from '@/lib/api-response'
import { prisma } from '@/lib/prisma'
import { z } from 'zod'
import { serializeReferrals } from '@/lib/referrals/serialize'
import { notifyReferralConsentRequested } from '@/lib/referrals/notifications'

const CreateSchema = z
  .object({
    targetType: z.enum(['DOCTOR', 'FACILITY']).default('DOCTOR'),
    toDoctorId: z.string().uuid().optional().nullable(),
    toFacilityId: z.string().uuid().optional().nullable(),
    clientId: z.string().uuid(),
    reason: z.string().min(5).max(500),
    notes: z.string().max(1000).optional(),
    appointmentId: z.string().uuid().optional(),
  })
  .superRefine((data, ctx) => {
    if (data.targetType === 'DOCTOR' && !data.toDoctorId) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'toDoctorId is required', path: ['toDoctorId'] })
    }
    if (data.targetType === 'FACILITY' && !data.toFacilityId) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'toFacilityId is required', path: ['toFacilityId'] })
    }
  })

const REFERRAL_INCLUDE = {
  fromDoctor: { select: { id: true, firstName: true, lastName: true, specialization: true, userId: true } },
  toDoctor: { select: { id: true, firstName: true, lastName: true, specialization: true, userId: true } },
  toFacility: { select: { id: true, name: true, type: true, city: true, country: true, userId: true } },
} satisfies Prisma.ReferralInclude

async function getDoctorProfile(userId: string) {
  return prisma.doctorProfile.findUnique({
    where: { userId },
    select: { id: true, approvalStatus: true },
  })
}

export async function GET(req: NextRequest) {
  try {
    const auth = await requireAuth({ roles: [Role.DOCTOR, Role.FACILITY] })
    if (!auth.success) return fromAppError(auth.error)

    const statusParam = req.nextUrl.searchParams.get('status')
    const validStatus =
      statusParam && Object.values(ReferralStatus).includes(statusParam as ReferralStatus)
        ? (statusParam as ReferralStatus)
        : undefined

    if (auth.context.role === Role.FACILITY) {
      const facility = await prisma.facilityProfile.findUnique({
        where: { userId: auth.context.userId },
        select: { id: true },
      })
      if (!facility) return ok([])
      const referrals = await prisma.referral.findMany({
        where: {
          toFacilityId: facility.id,
          patientConsentStatus: 'APPROVED',
          ...(validStatus ? { status: validStatus } : {}),
        },
        orderBy: { createdAt: 'desc' },
        take: 50,
        include: REFERRAL_INCLUDE,
      })
      return ok(await serializeReferrals(referrals))
    }

    const doctor = await getDoctorProfile(auth.context.userId)
    if (!doctor) return fail('ملف الطبيب غير موجود', { code: 'NOT_FOUND', status: 404 })

    const direction = req.nextUrl.searchParams.get('direction') ?? 'all'
    const where: Prisma.ReferralWhereInput = {}
    if (direction === 'sent') where.fromDoctorId = doctor.id
    else if (direction === 'received') {
      where.toDoctorId = doctor.id
      where.patientConsentStatus = 'APPROVED'
    } else {
      where.OR = [
        { fromDoctorId: doctor.id },
        { toDoctorId: doctor.id, patientConsentStatus: 'APPROVED' },
      ]
    }
    if (validStatus) where.status = validStatus

    const referrals = await prisma.referral.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: 50,
      include: REFERRAL_INCLUDE,
    })

    return ok(await serializeReferrals(referrals))
  } catch (err) {
    console.error('[GET /api/referrals]', err)
    return serverError()
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAuth({ roles: [Role.DOCTOR], requireApproved: true })
    if (!auth.success) return fromAppError(auth.error)

    const doctor = await getDoctorProfile(auth.context.userId)
    if (!doctor || doctor.approvalStatus !== ApprovalStatus.APPROVED) {
      return fail('يجب أن يكون حسابك معتمداً لإرسال إحالات', { code: 'BAD_REQUEST', status: 400 })
    }

    const body = await req.json().catch(() => null)
    const parsed = CreateSchema.safeParse(body)
    if (!parsed.success) return fail('بيانات غير صحيحة', { code: 'BAD_REQUEST', status: 400 })

    const { targetType, toDoctorId, toFacilityId, clientId, reason, notes, appointmentId } = parsed.data

    const hasClientRelation = await prisma.appointment.findFirst({
      where: {
        clientId,
        doctorId: doctor.id,
        deletedAt: null,
        status: { in: ['CONFIRMED', 'COMPLETED'] },
      },
      select: { id: true },
    })
    if (!hasClientRelation) {
      return fail('يمكنك إحالة مرضى لديك موعد مؤكد أو مكتمل معهم فقط', { code: 'BAD_REQUEST', status: 400 })
    }

    if (targetType === 'DOCTOR') {
      if (!toDoctorId) return fail('الطبيب المستهدف مطلوب', { code: 'BAD_REQUEST', status: 400 })
      if (toDoctorId === doctor.id) {
        return fail('لا يمكنك الإحالة إلى نفسك', { code: 'FORBIDDEN', status: 403 })
      }
      const toDoctor = await prisma.doctorProfile.findFirst({
        where: { id: toDoctorId, approvalStatus: ApprovalStatus.APPROVED, deletedAt: null },
        select: { id: true },
      })
      if (!toDoctor) return fail('الطبيب المستهدف غير متاح', { code: 'BAD_REQUEST', status: 400 })

      const duplicate = await prisma.referral.findFirst({
        where: {
          fromDoctorId: doctor.id,
          toDoctorId,
          clientId,
          status: { in: ['PENDING', 'ACCEPTED'] },
        },
      })
      if (duplicate) return fail('توجد إحالة نشطة لهذا المريض مع نفس الطبيب', { code: 'BAD_REQUEST', status: 400 })

      const referral = await prisma.referral.create({
        data: {
          fromDoctorId: doctor.id,
          targetType: ReferralTargetType.DOCTOR,
          toDoctorId,
          clientId,
          reason,
          notes,
          appointmentId,
        },
        include: REFERRAL_INCLUDE,
      })

      notifyReferralConsentRequested(referral.id).catch(console.error)
      const [serialized] = await serializeReferrals([referral])
      return created(serialized)
    }

    // Facility referral (Hospital / Medical Center / Lab / Clinic)
    if (!toFacilityId) return fail('المنشأة المستهدفة مطلوبة', { code: 'BAD_REQUEST', status: 400 })
    const toFacility = await prisma.facilityProfile.findFirst({
      where: { id: toFacilityId, approvalStatus: ApprovalStatus.APPROVED, deletedAt: null },
      select: { id: true },
    })
    if (!toFacility) return fail('المنشأة المستهدفة غير متاحة', { code: 'BAD_REQUEST', status: 400 })

    const duplicate = await prisma.referral.findFirst({
      where: {
        fromDoctorId: doctor.id,
        toFacilityId,
        clientId,
        status: { in: ['PENDING', 'ACCEPTED'] },
      },
    })
    if (duplicate) return fail('توجد إحالة نشطة لهذا المريض مع نفس المنشأة', { code: 'BAD_REQUEST', status: 400 })

    const referral = await prisma.referral.create({
      data: {
        fromDoctorId: doctor.id,
        targetType: ReferralTargetType.FACILITY,
        toFacilityId,
        clientId,
        reason,
        notes,
        appointmentId,
      },
      include: REFERRAL_INCLUDE,
    })

    notifyReferralConsentRequested(referral.id).catch(console.error)
    const [serialized] = await serializeReferrals([referral])
    return created(serialized)
  } catch (err) {
    console.error('[POST /api/referrals]', err)
    return serverError()
  }
}
