import { NextRequest } from 'next/server'
import { Role, ReferralStatus } from '@prisma/client'
import { requireAuth } from '@/infrastructure/auth/providers/role-guard'
import { ok, fromAppError, serverError, fail } from '@/lib/api-response'
import { prisma } from '@/lib/prisma'
import { z } from 'zod'
import { canTransition, serializeReferral } from '@/lib/referrals/serialize'
import { awardReferralReward } from '@/lib/referrals/award-reward'
import {
  notifyReferralAccepted,
  notifyReferralCancelled,
} from '@/lib/referrals/notifications'

const UpdateSchema = z.object({
  status: z.enum(['ACCEPTED', 'COMPLETED', 'CANCELLED']),
  resultNotes: z.string().max(1000).optional(),
})

export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params
    const auth = await requireAuth({ roles: [Role.DOCTOR, Role.FACILITY] })
    if (!auth.success) return fromAppError(auth.error)

    const body = await req.json().catch(() => null)
    const parsed = UpdateSchema.safeParse(body)
    if (!parsed.success) return fail('بيانات غير صحيحة', { code: 'BAD_REQUEST', status: 400 })
    const { status, resultNotes } = parsed.data

    const referral = await prisma.referral.findUnique({
      where: { id },
      include: {
        fromDoctor: { select: { id: true, firstName: true, lastName: true, specialization: true, userId: true } },
        toDoctor: { select: { id: true, firstName: true, lastName: true, specialization: true, userId: true } },
        toFacility: { select: { id: true, name: true, type: true, city: true, country: true, userId: true } },
      },
    })
    if (!referral) return fail('الإحالة غير موجودة', { code: 'NOT_FOUND', status: 404 })

    let isSender = false
    let isReceiver = false

    if (auth.context.role === Role.DOCTOR) {
      const doctor = await prisma.doctorProfile.findUnique({
        where: { userId: auth.context.userId },
        select: { id: true },
      })
      if (!doctor) return fail('ملف الطبيب غير موجود', { code: 'NOT_FOUND', status: 404 })
      isSender = referral.fromDoctorId === doctor.id
      isReceiver = referral.toDoctorId === doctor.id
    } else if (auth.context.role === Role.FACILITY) {
      const facility = await prisma.facilityProfile.findUnique({
        where: { userId: auth.context.userId },
        select: { id: true },
      })
      if (!facility) return fail('ملف المنشأة غير موجود', { code: 'NOT_FOUND', status: 404 })
      isReceiver = referral.toFacilityId === facility.id
    }

    if (!isSender && !isReceiver) {
      return fail('غير مصرح بتعديل هذه الإحالة', { code: 'FORBIDDEN', status: 403 })
    }

    if (
      isReceiver &&
      (referral.patientConsentStatus !== 'APPROVED' ||
        referral.receiverConsentStatus !== 'APPROVED')
    ) {
      return fail('الإحالة بانتظار موافقة المريض والجهة المُحال إليها ولم تُفعَّل بعد', { code: 'FORBIDDEN', status: 403 })
    }
    if (status === 'ACCEPTED') {
      return fail('تُفعَّل الإحالة بموافقة المريض والجهة المُحال إليها، لا بقبول مباشر', { code: 'BAD_REQUEST', status: 400 })
    }

    const nextStatus = status as ReferralStatus
    if (!canTransition(referral.status, nextStatus)) {
      return fail('انتقال حالة غير مسموح', { code: 'FORBIDDEN', status: 403 })
    }
    if (nextStatus === ReferralStatus.ACCEPTED && !isReceiver) {
      return fail('فقط المستلم يمكنه قبول الإحالة', { code: 'BAD_REQUEST', status: 400 })
    }
    if (nextStatus === ReferralStatus.COMPLETED && !isReceiver) {
      return fail('فقط المستلم يمكنه إتمام الإحالة', { code: 'BAD_REQUEST', status: 400 })
    }
    if (nextStatus === ReferralStatus.CANCELLED && referral.status === ReferralStatus.COMPLETED) {
      return fail('لا يمكن إلغاء إحالة مكتملة', { code: 'BAD_REQUEST', status: 400 })
    }

    const updated = await prisma.referral.update({
      where: { id },
      data: {
        status: nextStatus,
        ...(resultNotes !== undefined && { resultNotes }),
      },
      include: {
        fromDoctor: { select: { id: true, firstName: true, lastName: true, specialization: true, userId: true } },
        toDoctor: { select: { id: true, firstName: true, lastName: true, specialization: true, userId: true } },
        toFacility: { select: { id: true, name: true, type: true, city: true, country: true, userId: true } },
      },
    })

    if (nextStatus === ReferralStatus.ACCEPTED) {
      notifyReferralAccepted(id).catch(console.error)
    }
    if (nextStatus === ReferralStatus.CANCELLED) {
      notifyReferralCancelled(id, auth.context.userId).catch(console.error)
    }
    if (nextStatus === ReferralStatus.COMPLETED) {
      awardReferralReward(id).catch(console.error)
    }

    return ok(await serializeReferral(updated))
  } catch (err) {
    console.error('[PUT /api/referrals/[id]/status]', err)
    return serverError()
  }
}
