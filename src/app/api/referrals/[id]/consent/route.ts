import { NextRequest } from 'next/server'
import { ReferralConsentStatus, ReferralStatus } from '@prisma/client'
import { requirePatientAuth } from '@/infrastructure/auth/providers/role-guard'
import { ok, fromAppError, serverError, fail } from '@/lib/api-response'
import { prisma } from '@/lib/prisma'
import { z } from 'zod'
import {
  notifyReferralActivated,
  notifyReferralConsentDecided,
} from '@/lib/referrals/notifications'

const ConsentSchema = z.object({
  decision: z.enum(['APPROVED', 'REJECTED']),
})

// Patient consent gate (decision 2026-12-23): only the referred patient
// can approve or reject, the decision time is recorded, approval activates
// the referral and notifies the receiver, rejection cancels it.
export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params
    const auth = await requirePatientAuth()
    if (!auth.success) return fromAppError(auth.error)

    const body = await req.json().catch(() => null)
    const parsed = ConsentSchema.safeParse(body)
    if (!parsed.success) return fail('بيانات غير صحيحة', { code: 'BAD_REQUEST', status: 400 })

    const referral = await prisma.referral.findUnique({
      where: { id },
      select: { id: true, clientId: true, status: true, patientConsentStatus: true, receiverConsentStatus: true },
    })
    // Same response for missing and not-yours: do not leak existence.
    if (!referral || referral.clientId !== auth.context.userId) {
      return fail('الإحالة غير موجودة', { code: 'NOT_FOUND', status: 404 })
    }
    if (referral.patientConsentStatus !== ReferralConsentStatus.PENDING) {
      return fail('تم تسجيل قرارك على هذه الإحالة مسبقاً', { code: 'BAD_REQUEST', status: 400 })
    }
    if (referral.status === ReferralStatus.CANCELLED || referral.status === ReferralStatus.COMPLETED) {
      return fail('هذه الإحالة منتهية ولا تقبل قراراً جديداً', { code: 'BAD_REQUEST', status: 400 })
    }

    const approved = parsed.data.decision === 'APPROVED'
    const updated = await prisma.referral.update({
      where: { id },
      data: {
        patientConsentStatus: approved
          ? ReferralConsentStatus.APPROVED
          : ReferralConsentStatus.REJECTED,
        patientConsentAt: new Date(),
        // Activation only when BOTH patient and receiver approved.
        ...(approved
          ? referral.receiverConsentStatus === ReferralConsentStatus.APPROVED
            ? { status: ReferralStatus.ACCEPTED }
            : {}
          : { status: ReferralStatus.CANCELLED }),
      },
      select: { id: true, status: true, patientConsentStatus: true, patientConsentAt: true },
    })

    if (approved && referral.receiverConsentStatus === ReferralConsentStatus.APPROVED) {
      notifyReferralActivated(id).catch(console.error)
    }
    notifyReferralConsentDecided(id, approved).catch(console.error)

    return ok(updated)
  } catch (err) {
    console.error('[PUT /api/referrals/[id]/consent]', err)
    return serverError()
  }
}
