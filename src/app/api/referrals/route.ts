import { NextRequest } from 'next/server'
import { Role, ApprovalStatus, ReferralStatus, ReferralTargetType, Prisma } from '@prisma/client'
import { requireAuth } from '@/infrastructure/auth/providers/role-guard'
import { ok, created, fromAppError, serverError, fail } from '@/lib/api-response'
import { prisma } from '@/lib/prisma'
import { z } from 'zod'
import { serializeReferrals } from '@/lib/referrals/serialize'
import {
  notifyReferralConsentRequested,
  notifyReferralReceiverConsentRequested,
} from '@/lib/referrals/notifications'
import { validateSettlementAmount } from '@/lib/referrals/settlement'

const CreateSchema = z
  .object({
    targetType: z.enum(['DOCTOR', 'FACILITY']).default('DOCTOR'),
    toDoctorId: z.string().uuid().optional().nullable(),
    toFacilityId: z.string().uuid().optional().nullable(),
    clientId: z.string().uuid(),
    reason: z.string().min(5).max(500),
    notes: z.string().max(1000).optional(),
    appointmentId: z.string().uuid().optional(),
    // true = paid referral covered by the original payment;
    // false = unpaid transfer, patient pays the receiver fee.
    isPaidReferral: z.boolean().default(false),
    // Paid referral to a doctor: settlement amount agreed between the
    // two doctors, proposed by the referring doctor and shown to the
    // receiver before consent. Settled from the referring doctor's
    // balance on activation; never an extra patient charge.
    settlementAmount: z.number().positive().optional(),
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
      where.OR = [
        { receiverConsentStatus: 'PENDING' },
        { patientConsentStatus: 'APPROVED' },
      ]
    } else {
      where.OR = [
        { fromDoctorId: doctor.id },
        {
          toDoctorId: doctor.id,
          OR: [
            { receiverConsentStatus: 'PENDING' },
            { patientConsentStatus: 'APPROVED' },
          ],
        },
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

    const { targetType, toDoctorId, toFacilityId, clientId, reason, notes, isPaidReferral, settlementAmount } = parsed.data
    let { appointmentId } = parsed.data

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
      return fail('يمكنك إحالة عملاء لديك موعد مؤكد أو مكتمل معهم فقط', { code: 'BAD_REQUEST', status: 400 })
    }

    let coveredFeeAmount: number | undefined
    if (isPaidReferral) {
      const paidAppointment = await prisma.appointment.findFirst({
        where: {
          ...(appointmentId ? { id: appointmentId } : {}),
          clientId,
          doctorId: doctor.id,
          deletedAt: null,
          isPaid: true,
        },
        orderBy: { paidAt: 'desc' },
        select: { id: true, fee: true, depositAmount: true },
      })
      if (!paidAppointment) {
        return fail('الإحالة المدفوعة تتطلب موعداً مدفوعاً أصلاً مع هذا العميل', { code: 'BAD_REQUEST', status: 400 })
      }
      appointmentId = paidAppointment.id
      coveredFeeAmount = Number(paidAppointment.fee ?? paidAppointment.depositAmount ?? 0) || undefined
    }

    if (targetType === 'DOCTOR') {
      if (!toDoctorId) return fail('الطبيب المستهدف مطلوب', { code: 'BAD_REQUEST', status: 400 })
      if (toDoctorId === doctor.id) {
        return fail('لا يمكنك الإحالة إلى نفسك', { code: 'FORBIDDEN', status: 403 })
      }
      const toDoctor = await prisma.doctorProfile.findFirst({
        where: { id: toDoctorId, approvalStatus: ApprovalStatus.APPROVED, deletedAt: null },
        select: { id: true, consultationFee: true },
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
      if (duplicate) return fail('توجد إحالة نشطة لهذا العميل مع نفس الطبيب', { code: 'BAD_REQUEST', status: 400 })

      const patientFeeAmount = isPaidReferral
        ? undefined
        : toDoctor.consultationFee
          ? Number(toDoctor.consultationFee)
          : undefined
      if (!isPaidReferral && !patientFeeAmount) {
        return fail('التحويل غير المدفوع يتطلب أن يكون للطبيب الجديد سعر استشارة محدد ليراه العميل قبل الموافقة', { code: 'BAD_REQUEST', status: 400 })
      }
      if (!isPaidReferral && settlementAmount !== undefined) {
        return fail('مبلغ التسوية للإحالة المدفوعة فقط', { code: 'BAD_REQUEST', status: 400 })
      }
      if (isPaidReferral) {
        const settlementError = validateSettlementAmount(settlementAmount, coveredFeeAmount)
        if (settlementError) return fail(settlementError, { code: 'BAD_REQUEST', status: 400 })
        const sender = await prisma.doctorProfile.findUnique({
          where: { id: doctor.id },
          select: { piBalance: true },
        })
        if (!sender || Number(sender.piBalance) < (settlementAmount ?? 0)) {
          return fail('رصيدك الحالي لا يكفي مبلغ التسوية المقترح', { code: 'BAD_REQUEST', status: 400 })
        }
      }

      const referral = await prisma.referral.create({
        data: {
          fromDoctorId: doctor.id,
          targetType: ReferralTargetType.DOCTOR,
          toDoctorId,
          clientId,
          reason,
          notes,
          appointmentId,
          isPaidReferral,
          coveredFeeAmount,
          patientFeeAmount,
          settlementAmount: isPaidReferral ? settlementAmount : undefined,
        },
        include: REFERRAL_INCLUDE,
      })

      notifyReferralConsentRequested(referral.id).catch(console.error)
      notifyReferralReceiverConsentRequested(referral.id).catch(console.error)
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
    if (duplicate) return fail('توجد إحالة نشطة لهذا العميل مع نفس المنشأة', { code: 'BAD_REQUEST', status: 400 })
    if (!isPaidReferral) {
      return fail('التحويل غير المدفوع متاح إلى طبيب بسعر استشارة محدد فقط، أو اختر إحالة مدفوعة للمنشأة', { code: 'BAD_REQUEST', status: 400 })
    }
    if (settlementAmount !== undefined) {
      // Facilities have no piBalance; settlement is doctor-to-doctor only.
      return fail('تسوية مبلغ الاتفاق بين طبيبين فقط، لا تنطبق على إحالة منشأة', { code: 'BAD_REQUEST', status: 400 })
    }

    const referral = await prisma.referral.create({
      data: {
        fromDoctorId: doctor.id,
        targetType: ReferralTargetType.FACILITY,
        toFacilityId,
        clientId,
        reason,
        notes,
        appointmentId,
        isPaidReferral,
        coveredFeeAmount,
      },
      include: REFERRAL_INCLUDE,
    })

    notifyReferralConsentRequested(referral.id).catch(console.error)
    notifyReferralReceiverConsentRequested(referral.id).catch(console.error)
    const [serialized] = await serializeReferrals([referral])
    return created(serialized)
  } catch (err) {
    console.error('[POST /api/referrals]', err)
    return serverError()
  }
}
