import { TransactionStatus, TransactionType } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { sendA2UPayout } from '@/lib/pi/a2u-payout'
import { reconcileCompletedA2URefundRow } from '@/lib/payment/instant-consult-escrow'
import { buildInstantConsultRefundMessage } from '@/lib/payment/instant-consult-refund-split'
import { classifyAppointmentRefund, type AppointmentRefundMode } from '@/lib/payment/appointment-refund-mode'
export type { AppointmentRefundMode } from '@/lib/payment/appointment-refund-mode'

const APPOINTMENT_PAYMENT_TYPES = [
  TransactionType.APPOINTMENT_FEE,
  TransactionType.DEPOSIT,
  TransactionType.FINAL_PAYMENT,
] as const

function txNotes(payload: Record<string, unknown>) {
  return JSON.stringify(payload)
}

function round4(n: number): number {
  return Math.round(n * 10000) / 10000
}

export type AppointmentRefundResult = {
  refunded: boolean
  amount?: number
  already?: boolean
  error?: string
  creditRefund?: number
  walletRefund?: number
  walletMode?: 'completed' | 'pending' | 'skipped'
  mode?: AppointmentRefundMode
  /** Platform fee (5%) portion returned with this refund. */
  platformFeeReturned?: number
  /** Doctor share (95%) clawed back with this refund. */
  doctorShareClawedBack?: number
  /** Paid-referral settlement reversed back to the referring doctor. */
  settlementReversed?: number
}

export type AppointmentRefundOptions = {
  /** Partial refund amount in Pi. Defaults to the full remaining paid amount. */
  amount?: number
  /** Set when the doctor initiates the refund from their dashboard. */
  initiatedByDoctorId?: string
}

/**
 * Refund Pi paid for an appointment back to the patient, in full or in
 * part (owner decision 2026-12-23: the doctor may return the amount to
 * the patient). Extends the original cancellation refund; same payout
 * route (Pi A2U wallet; a failed payout stays visibly PENDING and
 * retryable, never silently converted to internal credit).
 *
 * Accounting, proportional to the refunded fraction of what was paid:
 * - the platform returns its 5% fee share (refund row carries a negative
 *   platformFee so completed aggregates net correctly),
 * - the doctor's 95% share is clawed back from piBalance,
 * - a paid-referral settlement already paid to a receiving doctor is
 *   reversed proportionally (receiver -> referring doctor, ledger pair),
 *   and an unsettled agreed amount is reduced proportionally, so no
 *   settlement is ever paid from money returned to the patient. A full
 *   refund cancels a still-pending paid referral.
 * Double refunds are prevented by summing prior REFUND rows under an
 * appointment row lock before claiming the new refund row.
 */
export async function refundAppointmentPayments(
  appointmentId: string,
  reason?: string,
  options: AppointmentRefundOptions = {},
): Promise<AppointmentRefundResult> {
  const appointment = await prisma.appointment.findUnique({
    where: { id: appointmentId },
    select: { id: true, clientId: true, doctorId: true, isPaid: true, isDepositPaid: true },
  })
  if (!appointment) return { refunded: false, already: true, mode: 'no_payment' }

  const paidTxs = await prisma.transaction.findMany({
    where: {
      appointmentId,
      type: { in: [...APPOINTMENT_PAYMENT_TYPES] },
      status: { in: [TransactionStatus.COMPLETED, TransactionStatus.REFUNDED] },
    },
    orderBy: { createdAt: 'asc' },
  })
  if (paidTxs.length === 0) {
    if (!appointment.isPaid && !appointment.isDepositPaid) {
      return { refunded: false, already: true, amount: 0, mode: 'no_payment' }
    }
    // Owner preview payment marks isPaid without any financial
    // Transaction (no coins moved). Clear the flags and say so
    // explicitly instead of silently pretending a refund happened.
    await prisma.appointment.update({
      where: { id: appointmentId },
      data: { isPaid: false, isDepositPaid: false, depositAmount: null },
    }).catch(() => {})
    return { refunded: false, already: true, amount: 0, mode: 'preview_no_transaction' }
  }

  const totalPaid = round4(paidTxs.reduce((sum, tx) => sum + Number(tx.amountTotal), 0))
  const totalPlatformFee = round4(paidTxs.reduce((sum, tx) => sum + Number(tx.platformFee), 0))
  if (totalPaid <= 0.0001) return { refunded: false, already: true, mode: 'no_payment' }

  const client = await prisma.user.findUnique({
    where: { id: appointment.clientId },
    select: {
      id: true,
      piUid: true,
      piUsername: true,
      clientProfile: { select: { id: true } },
    },
  })
  if (!client) return { refunded: false, already: true, mode: 'failed', error: 'حساب المريض غير موجود' }

  // Claim the refund under the appointment row lock so two concurrent
  // refunds cannot together exceed what was paid.
  let claim: { id: string; amount: number; alreadyRefunded: number } | { error: string }
  try {
    claim = await prisma.$transaction(async db => {
      await db.$queryRaw`SELECT id FROM appointments WHERE id = ${appointmentId} FOR UPDATE`
      const prior = await db.transaction.findMany({
        where: {
          appointmentId,
          type: TransactionType.REFUND,
          status: { in: [TransactionStatus.COMPLETED, TransactionStatus.PENDING] },
        },
        select: { amountTotal: true },
      })
      const alreadyRefunded = round4(prior.reduce((s, t) => s + Number(t.amountTotal), 0))
      const remaining = round4(totalPaid - alreadyRefunded)
      if (remaining <= 0.0001) return { error: 'تم استرداد مبلغ هذا الموعد كاملاً مسبقاً' }
      const amount = options.amount === undefined ? remaining : round4(options.amount)
      if (!Number.isFinite(amount) || amount <= 0) return { error: 'مبلغ الاسترداد يجب أن يكون أكبر من صفر' }
      if (amount > remaining) {
        return { error: `مبلغ الاسترداد يتجاوز المتبقي المدفوع (${remaining} π)` }
      }
      const row = await db.transaction.create({
        data: {
          userId: client.id,
          doctorId: appointment.doctorId,
          appointmentId,
          type: TransactionType.REFUND,
          status: TransactionStatus.PENDING,
          amountTotal: amount,
          platformFee: 0,
          receiverAmount: 0,
          notes: txNotes({
            purpose: 'APPOINTMENT_REFUND',
            appointmentId,
            reason: reason ?? null,
            initiatedByDoctorId: options.initiatedByDoctorId ?? null,
            originalTransactionIds: paidTxs.map(t => t.id),
            piUsername: client.piUsername,
            walletMode: 'processing',
          }),
        },
        select: { id: true },
      })
      return { id: row.id, amount, alreadyRefunded }
    })
  } catch (err) {
    console.error('[refundAppointmentPayments claim]', err)
    return { refunded: false, mode: 'failed', error: 'تعذر بدء الاسترداد، حاول مجدداً' }
  }
  if ('error' in claim) return { refunded: false, already: true, mode: 'already_refunded', error: claim.error }

  const { amount: totalRefund, alreadyRefunded } = claim
  const fraction = totalRefund / totalPaid
  const platformFeeReturned = round4(totalPlatformFee * fraction)
  const doctorShare = round4(totalRefund - platformFeeReturned)
  const fullyRefunded = round4(alreadyRefunded + totalRefund) >= totalPaid - 0.0001

  // Doctor-initiated refunds must be coverable from the doctor's balance
  // (plus any settlement reversal coming back), so the platform never
  // funds a doctor's goodwill refund. Checked before payout; the claim
  // row is failed if not coverable.
  if (options.initiatedByDoctorId && appointment.doctorId) {
    const doctor = await prisma.doctorProfile.findUnique({
      where: { id: appointment.doctorId },
      select: { piBalance: true, piPendingBalance: true },
    })
    const referrals = await prisma.referral.findMany({
      where: { appointmentId, isPaidReferral: true, toDoctorId: { not: null } },
      select: { settlementAmount: true, settlementSettledAt: true, settlementReversedAmount: true },
    })
    const expectedReversal = referrals.reduce((sum, r) => {
      if (!r.settlementSettledAt || !r.settlementAmount) return sum
      const settled = Number(r.settlementAmount)
      const left = settled - Number(r.settlementReversedAmount)
      return sum + (fullyRefunded ? left : Math.min(left, round4(settled * fraction)))
    }, 0)
    if (Number(doctor?.piBalance ?? 0) + Number(doctor?.piPendingBalance ?? 0) + expectedReversal < doctorShare - 0.0001) {
      await prisma.transaction.update({
        where: { id: claim.id },
        data: {
          status: TransactionStatus.FAILED,
          notes: txNotes({
            purpose: 'APPOINTMENT_REFUND',
            appointmentId,
            reason: reason ?? null,
            failed: 'INSUFFICIENT_DOCTOR_BALANCE',
          }),
        },
      })
      return {
        refunded: false,
        error: 'رصيدك الحالي لا يكفي حصة الاسترداد المطلوبة بعد خصم عمولة المنصة العائدة',
      }
    }
  }

  let walletRefund = totalRefund
  let creditRefund = 0
  let walletMode: 'completed' | 'pending' | 'skipped' = 'skipped'
  let a2uMeta: Record<string, unknown> = {}

  if (walletRefund > 0.0001 && client.piUid) {
    const payout = await sendA2UPayout({
      uid: client.piUid,
      amount: walletRefund,
      memo: 'MRI — استرداد موعد',
      metadata: { purpose: 'APPOINTMENT_REFUND', appointmentId },
    })
    if (payout.ok && payout.mode === 'completed') {
      walletMode = 'completed'
      a2uMeta = { piPaymentId: payout.piPaymentId, txHash: payout.txHash, toAddress: payout.toAddress ?? null }
    } else if (payout.ok && payout.mode === 'pending') {
      walletMode = 'pending'
      a2uMeta = { piPaymentId: payout.piPaymentId, toAddress: payout.toAddress ?? null }
    } else {
      // Money paid from a wallet must return to a wallet. A failed A2U
      // creation is NOT internal credit and NOT completed: keep the
      // claim PENDING in the owner queue, retryable from there.
      walletMode = 'pending'
      a2uMeta = { failureReason: payout.message, retryable: true }
    }
  } else if (walletRefund > 0.0001) {
    walletMode = 'pending'
    a2uMeta = { failureReason: 'MISSING_PI_UID', retryable: true }
  }

  const creditProfileId = client.clientProfile?.id ?? null

  const refundStatus =
    walletMode === 'pending' ? TransactionStatus.PENDING : TransactionStatus.COMPLETED
  let settlementReversedTotal = 0

  await prisma.$transaction(async db => {
    // Reverse / reduce paid-referral settlements tied to this payment
    // first, so the referring doctor is made whole before clawback.
    const referrals = await db.referral.findMany({
      where: { appointmentId, isPaidReferral: true },
      select: {
        id: true,
        status: true,
        fromDoctorId: true,
        toDoctorId: true,
        settlementAmount: true,
        settlementSettledAt: true,
        settlementReversedAmount: true,
        fromDoctor: { select: { userId: true } },
      },
    })
    for (const ref of referrals) {
      const settled = ref.settlementAmount ? Number(ref.settlementAmount) : 0
      if (ref.settlementSettledAt && settled > 0 && ref.toDoctorId) {
        const left = round4(settled - Number(ref.settlementReversedAmount))
        const reversal = fullyRefunded ? left : Math.min(left, round4(settled * fraction))
        if (reversal > 0.0001) {
          const receiver = await db.doctorProfile.findUnique({
            where: { id: ref.toDoctorId },
            select: { piBalance: true },
          })
          const actual = Math.min(reversal, Math.max(0, Number(receiver?.piBalance ?? 0)))
          if (actual > 0.0001) {
            await db.doctorProfile.update({
              where: { id: ref.toDoctorId },
              data: { piBalance: { decrement: actual } },
            })
            await db.doctorProfile.update({
              where: { id: ref.fromDoctorId },
              data: { piBalance: { increment: actual } },
            })
            const notes = (direction: string, counterpartyDoctorId: string) =>
              JSON.stringify({ referralId: ref.id, direction, counterpartyDoctorId, refundTransactionId: claim.id })
            await db.transaction.createMany({
              data: [
                {
                  userId: ref.fromDoctor.userId,
                  doctorId: ref.toDoctorId,
                  appointmentId,
                  type: TransactionType.REFERRAL_SETTLEMENT,
                  status: TransactionStatus.COMPLETED,
                  amountTotal: 0,
                  platformFee: 0,
                  receiverAmount: -actual,
                  notes: notes('reversal_debit', ref.fromDoctorId),
                },
                {
                  userId: ref.fromDoctor.userId,
                  doctorId: ref.fromDoctorId,
                  appointmentId,
                  type: TransactionType.REFERRAL_SETTLEMENT,
                  status: TransactionStatus.COMPLETED,
                  amountTotal: 0,
                  platformFee: 0,
                  receiverAmount: actual,
                  notes: notes('reversal_credit', ref.toDoctorId),
                },
              ],
            })
            settlementReversedTotal = round4(settlementReversedTotal + actual)
          }
          await db.referral.update({
            where: { id: ref.id },
            data: { settlementReversedAmount: { increment: reversal } },
          })
        }
      } else if (!ref.settlementSettledAt && settled > 0) {
        // Not yet settled: shrink the agreed amount proportionally so it
        // is never settled from money returned to the patient.
        const reduced = fullyRefunded ? 0 : Math.max(0, round4(settled - round4(settled * fraction)))
        await db.referral.update({
          where: { id: ref.id },
          data: {
            settlementAmount: reduced,
            ...(fullyRefunded && ref.status === 'PENDING' ? { status: 'CANCELLED' as const } : {}),
          },
        })
      } else if (fullyRefunded && ref.status === 'PENDING') {
        await db.referral.update({ where: { id: ref.id }, data: { status: 'CANCELLED' } })
      }
    }

    // Claw back the doctor's share: held pending balance first (cancel
    // before completion never touches withdrawable), then piBalance.
    if (appointment.doctorId && doctorShare > 0.0001) {
      const doctor = await db.doctorProfile.findUnique({
        where: { id: appointment.doctorId },
        select: { piBalance: true, piPendingBalance: true },
      })
      const fromPending = Math.min(doctorShare, Math.max(0, Number(doctor?.piPendingBalance ?? 0)))
      const fromBalance = Math.min(doctorShare - fromPending, Math.max(0, Number(doctor?.piBalance ?? 0)))
      if (fromPending > 0.0001 || fromBalance > 0.0001) {
        await db.doctorProfile.update({
          where: { id: appointment.doctorId },
          data: {
            ...(fromPending > 0.0001 ? { piPendingBalance: { decrement: fromPending } } : {}),
            ...(fromBalance > 0.0001 ? { piBalance: { decrement: fromBalance } } : {}),
          },
        })
      }
    }

    if (creditRefund > 0.0001 && creditProfileId) {
      await db.clientProfile.update({
        where: { id: creditProfileId },
        data: { piCreditBalance: { increment: creditRefund } },
      })
    }

    if (fullyRefunded) {
      await db.appointment.update({
        where: { id: appointmentId },
        data: { isPaid: false, isDepositPaid: false },
      })
      if (walletMode === 'completed') {
        await db.transaction.updateMany({
          where: {
            id: { in: paidTxs.map(t => t.id) },
            status: TransactionStatus.COMPLETED,
          },
          data: { status: TransactionStatus.REFUNDED },
        })
      }
    }

    await db.transaction.update({
      where: { id: claim.id },
      data: {
        status: refundStatus,
        // Negative: the platform returns its fee share of this refund.
        platformFee: -platformFeeReturned,
        receiverAmount: walletRefund + creditRefund,
        txHash: (a2uMeta.txHash as string | undefined) ?? undefined,
        notes: txNotes({
          purpose: 'APPOINTMENT_REFUND',
          appointmentId,
          reason: reason ?? null,
          initiatedByDoctorId: options.initiatedByDoctorId ?? null,
          partial: !fullyRefunded,
          platformFeeReturned,
          doctorShareClawedBack: doctorShare,
          settlementReversed: settlementReversedTotal,
          creditRefund,
          walletRefund,
          walletMode,
          originalTransactionIds: paidTxs.map(t => t.id),
          piUsername: client.piUsername,
          refundTransactionId: claim.id,
          ...a2uMeta,
        }),
      },
    })
  })

  if (walletMode === 'pending') {
    const owners = await prisma.user.findMany({ where: { role: 'OWNER', deletedAt: null }, select: { id: true } }).catch(() => [])
    await Promise.all(owners.map((o) => prisma.notification.create({
      data: {
        userId: o.id,
        title: '💸 استرداد موعد بانتظار تحويلك',
        body: `استرداد ${walletRefund.toFixed(4)} π ظاهر في قائمة الاستردادات المعلقة وقابل لإعادة المحاولة آليًا من هناك؛ لم يصل محفظة المريض بعد ولم يتحول لرصيد داخلي.`,
        type: 'APPOINTMENT_REFUND_PENDING',
        data: { appointmentId, amount: walletRefund, href: '/owner/patient-refunds' },
      },
    }).catch(() => {})))
  }
  const body = buildInstantConsultRefundMessage({ creditRefund, walletRefund }, walletMode)
  await prisma.notification.create({
    data: {
      userId: client.id,
      title: walletMode === 'pending' ? '💸 استرداد موعد قيد التحويل' : '💰 استرداد موعد',
      body: reason ? `${body} — السبب: ${reason}` : body,
      type: 'APPOINTMENT_REFUNDED',
      data: { appointmentId, amount: totalRefund, creditRefund, walletRefund, walletMode, reason: reason ?? null },
    },
  }).catch(() => {})

  return {
    refunded: true,
    amount: totalRefund,
    creditRefund,
    walletRefund,
    walletMode,
    mode: classifyAppointmentRefund({ walletMode, creditRefund, walletRefund }),
    platformFeeReturned,
    doctorShareClawedBack: doctorShare,
    settlementReversed: settlementReversedTotal,
  }
}
