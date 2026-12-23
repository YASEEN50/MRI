import { NextRequest } from 'next/server'
import { Role, ReferralConsentStatus, ReferralStatus } from '@prisma/client'
import { requireAuth } from '@/infrastructure/auth/providers/role-guard'
import { ok, fromAppError, serverError, fail } from '@/lib/api-response'
import { prisma } from '@/lib/prisma'
import { z } from 'zod'
import { notifyReferralActivated } from '@/lib/referrals/notifications'
import {
  applyReferralConsent,
  ReferralAlreadyDecidedError,
  SettlementBalanceError,
} from '@/lib/referrals/settlement'

const ConsentSchema = z.object({
  decision: z.enum(['APPROVED', 'REJECTED']),
})

// Receiver consent gate: the receiving doctor/facility accepts the referral
// on its terms (paid = covered by the original payment, unpaid = patient
// pays the shown fee). Activation needs this AND the patient consent.
export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params
    const auth = await requireAuth({ roles: [Role.DOCTOR, Role.FACILITY] })
    if (!auth.success) return fromAppError(auth.error)

    const body = await req.json().catch(() => null)
    const parsed = ConsentSchema.safeParse(body)
    if (!parsed.success) return fail('بيانات غير صحيحة', { code: 'BAD_REQUEST', status: 400 })

    const referral = await prisma.referral.findUnique({
      where: { id },
      select: {
        id: true,
        status: true,
        toDoctorId: true,
        toFacilityId: true,
        patientConsentStatus: true,
        receiverConsentStatus: true,
      },
    })
    if (!referral) return fail('الإحالة غير موجودة', { code: 'NOT_FOUND', status: 404 })

    let isReceiver = false
    if (auth.context.role === Role.DOCTOR) {
      const doctor = await prisma.doctorProfile.findUnique({
        where: { userId: auth.context.userId },
        select: { id: true },
      })
      isReceiver = Boolean(doctor && referral.toDoctorId === doctor.id)
    } else {
      const facility = await prisma.facilityProfile.findUnique({
        where: { userId: auth.context.userId },
        select: { id: true },
      })
      isReceiver = Boolean(facility && referral.toFacilityId === facility.id)
    }
    if (!isReceiver) return fail('غير مصرح بالقرار على هذه الإحالة', { code: 'FORBIDDEN', status: 403 })

    if (referral.receiverConsentStatus !== ReferralConsentStatus.PENDING) {
      return fail('تم تسجيل قرارك على هذه الإحالة مسبقاً', { code: 'BAD_REQUEST', status: 400 })
    }
    if (referral.status === ReferralStatus.CANCELLED || referral.status === ReferralStatus.COMPLETED) {
      return fail('هذه الإحالة منتهية ولا تقبل قراراً جديداً', { code: 'BAD_REQUEST', status: 400 })
    }

    const approved = parsed.data.decision === 'APPROVED'
    let updated
    try {
      // Consent, activation and the agreed settlement move together:
      // if the referring doctor's balance cannot cover the agreed
      // amount, nothing is recorded and the referral is not activated.
      updated = await applyReferralConsent(id, 'receiver', approved)
    } catch (e) {
      if (e instanceof SettlementBalanceError) {
        return fail('رصيد الطبيب المحيل لا يكفي مبلغ التسوية المتفق عليه، لم تُفعَّل الإحالة', { code: 'BAD_REQUEST', status: 400 })
      }
      if (e instanceof ReferralAlreadyDecidedError) {
        return fail('تم تسجيل قرارك على هذه الإحالة مسبقاً', { code: 'BAD_REQUEST', status: 400 })
      }
      throw e
    }

    if (approved && updated.status === ReferralStatus.ACCEPTED) {
      notifyReferralActivated(id).catch(console.error)
    }

    return ok(updated)
  } catch (err) {
    console.error('[PUT /api/referrals/[id]/receiver-consent]', err)
    return serverError()
  }
}
