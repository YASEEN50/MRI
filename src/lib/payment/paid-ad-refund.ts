import { PaidAdRefundStatus, PaidAdStatus, Prisma, TransactionStatus, TransactionType } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { sendA2UPayout } from '@/lib/pi/a2u-payout'
import {
  canRejectFromReview,
  refundableAmount,
  rejectedAdAction,
} from '@/lib/payment/paid-ad-refund-rules'

/**
 * Paid-ad rejection refund (owner decision 2026-12-23: "عندما يتم رفض
 * الاعلان ترجع الاموال لصاحبها"). The ad is paid before review, so a
 * rejection in review returns the full amount to the advertiser
 * automatically, with no platform fee deducted: the refund row carries
 * platformFee = -amount so completed aggregates net to zero and the
 * platform earns nothing from a rejected ad.
 *
 * Payout route mirrors appointment refunds: Pi A2U to the advertiser
 * wallet, falling back to credit balance (client piCreditBalance, or a
 * doctor advertiser's piBalance). If neither route is available the ad
 * is left in refundStatus FAILED, a visible retryable state, and the
 * owners are notified; retryPaidAdRefund re-runs it.
 *
 * Double refunds are prevented by claiming refundStatus NONE/FAILED ->
 * PENDING atomically (updateMany) together with the rejection itself,
 * and by checking for an existing PAID_AD_REFUND transaction row.
 */

export type PaidAdRefundResult = {
  rejected: boolean
  refundStatus: PaidAdRefundStatus
  amount?: number
  already?: boolean
  walletMode?: 'completed' | 'pending' | 'credit' | 'failed' | 'none'
  error?: string
}

type AdRow = {
  id: string
  title: string
  status: PaidAdStatus
  requesterUserId: string | null
  pricePi: { toString(): string } | number | null
  paidAt: Date | null
  rejectionReason: string | null
  refundStatus: PaidAdRefundStatus
}

function paidAmount(ad: AdRow): number {
  return refundableAmount(
    ad.paidAt,
    ad.pricePi != null ? Number(ad.pricePi) : null,
    ad.requesterUserId,
  )
}

async function notify(userId: string, title: string, body: string, type: string, data: Prisma.InputJsonValue) {
  await prisma.notification.create({ data: { userId, title, body, type, data } }).catch(() => {})
}

async function notifyOwners(title: string, body: string, type: string, data: Prisma.InputJsonValue) {
  const owners = await prisma.user.findMany({
    where: { role: 'OWNER', deletedAt: null },
    select: { id: true },
  })
  await Promise.all(owners.map((o) => notify(o.id, title, body, type, data)))
}

/**
 * Reject a paid ad in review and refund its owner in full.
 * Idempotent: rejecting an already-rejected ad returns the existing
 * refund state, and a FAILED refund is retried instead of rejected again.
 */
export async function rejectPaidAdWithRefund(
  adId: string,
  reviewerId: string,
  rejectionReason: string,
): Promise<PaidAdRefundResult> {
  const existing = await prisma.paidAdvertisement.findUnique({ where: { id: adId } })
  if (!existing) return { rejected: false, refundStatus: PaidAdRefundStatus.NONE, error: 'الإعلان غير موجود' }

  const amount = paidAmount(existing)
  const refundable = amount > 0.0001 && !!existing.requesterUserId

  if (existing.status === PaidAdStatus.REJECTED) {
    if (rejectedAdAction(existing.refundStatus, amount) === 'retry') {
      // Failed refund, or a legacy rejection predating this rule.
      return retryPaidAdRefund(adId)
    }
    return {
      rejected: true,
      refundStatus: existing.refundStatus,
      amount: existing.refundAmount != null ? Number(existing.refundAmount) : undefined,
      already: true,
    }
  }

  if (!canRejectFromReview(existing.status)) {
    return {
      rejected: false,
      refundStatus: existing.refundStatus,
      error: 'لا يمكن رفض إعلان منشور أو منتهٍ من خانة المراجعة',
    }
  }

  // Claim the rejection and the refund together, atomically, so a
  // concurrent reject/retry cannot refund twice.
  const claimed = await prisma.paidAdvertisement.updateMany({
    where: { id: adId, status: existing.status },
    data: {
      status: PaidAdStatus.REJECTED,
      rejectionReason,
      reviewedBy: reviewerId,
      reviewedAt: new Date(),
      refundStatus: refundable ? PaidAdRefundStatus.PENDING : PaidAdRefundStatus.NONE,
      refundAmount: refundable ? amount : null,
    },
  })
  if (claimed.count === 0) {
    // Lost the race: report the state the winner left behind.
    const now = await prisma.paidAdvertisement.findUnique({ where: { id: adId } })
    return {
      rejected: now?.status === PaidAdStatus.REJECTED,
      refundStatus: now?.refundStatus ?? PaidAdRefundStatus.NONE,
      already: true,
    }
  }

  if (!refundable) {
    if (existing.requesterUserId) {
      await notify(
        existing.requesterUserId,
        '❌ تم رفض إعلانك',
        `تم رفض إعلانك «${existing.title}» — السبب: ${rejectionReason}`,
        'PAID_AD_REJECTED_REFUNDED',
        { adId, amount: 0, rejectionReason },
      )
    }
    return { rejected: true, refundStatus: PaidAdRefundStatus.NONE, amount: 0, walletMode: 'none' }
  }

  return processClaimedRefund(existing, amount, rejectionReason)
}

/** Re-run a FAILED (or legacy NONE) refund for an already-rejected ad. */
export async function retryPaidAdRefund(adId: string): Promise<PaidAdRefundResult> {
  const ad = await prisma.paidAdvertisement.findUnique({ where: { id: adId } })
  if (!ad) return { rejected: false, refundStatus: PaidAdRefundStatus.NONE, error: 'الإعلان غير موجود' }
  if (ad.status !== PaidAdStatus.REJECTED) {
    return { rejected: false, refundStatus: ad.refundStatus, error: 'الإعلان ليس مرفوضاً' }
  }
  const amount = paidAmount(ad)
  if (amount <= 0.0001 || !ad.requesterUserId) {
    return { rejected: true, refundStatus: ad.refundStatus, amount: 0, already: true }
  }
  if (ad.refundStatus === PaidAdRefundStatus.COMPLETED) {
    return { rejected: true, refundStatus: ad.refundStatus, amount, already: true }
  }
  if (ad.refundStatus === PaidAdRefundStatus.PENDING) {
    // A pending refund with a Pi payment id is completable from the
    // owner refund queue (send from app wallet + txid). A pending claim
    // without one is stuck (crash before A2U creation): fail the stale
    // claim row and re-run so the advertiser is not trapped forever.
    const claimTx = ad.refundTransactionId
      ? await prisma.transaction.findUnique({ where: { id: ad.refundTransactionId }, select: { id: true, status: true, notes: true } })
      : null
    let hasPiPaymentId = false
    try { hasPiPaymentId = Boolean((JSON.parse(claimTx?.notes ?? '{}') as { piPaymentId?: string }).piPaymentId) } catch {}
    if (hasPiPaymentId) {
      return { rejected: true, refundStatus: ad.refundStatus, amount, already: true, walletMode: 'pending' }
    }
    if (claimTx && claimTx.status === TransactionStatus.PENDING) {
      await prisma.transaction.update({ where: { id: claimTx.id }, data: { status: TransactionStatus.FAILED } })
    }
    await prisma.paidAdvertisement.update({
      where: { id: adId },
      data: { refundStatus: PaidAdRefundStatus.FAILED, refundFailureReason: 'STUCK_CLAIM_NO_PI_PAYMENT' },
    })
    return retryPaidAdRefund(adId)
  }

  const claimed = await prisma.paidAdvertisement.updateMany({
    where: { id: adId, status: PaidAdStatus.REJECTED, refundStatus: ad.refundStatus },
    data: { refundStatus: PaidAdRefundStatus.PENDING, refundAmount: amount, refundFailureReason: null },
  })
  if (claimed.count === 0) {
    const now = await prisma.paidAdvertisement.findUnique({ where: { id: adId } })
    return { rejected: true, refundStatus: now?.refundStatus ?? PaidAdRefundStatus.NONE, amount, already: true }
  }

  return processClaimedRefund(ad, amount, ad.rejectionReason ?? '')
}

async function processClaimedRefund(
  ad: AdRow,
  amount: number,
  rejectionReason: string,
): Promise<PaidAdRefundResult> {
  const requesterUserId = ad.requesterUserId as string

  // Second guard: an earlier refund row for this ad already completed
  // or is still in flight to the wallet.
  const priorRows = await prisma.transaction.findMany({
    where: {
      userId: requesterUserId,
      type: TransactionType.REFUND,
      status: { in: [TransactionStatus.COMPLETED, TransactionStatus.PENDING] },
      notes: { contains: ad.id },
    },
    select: { id: true, status: true, notes: true },
  })
  const prior = priorRows.find((t) => {
    try {
      const meta = JSON.parse(t.notes ?? '{}') as { purpose?: string; adId?: string }
      return meta.purpose === 'PAID_AD_REFUND' && meta.adId === ad.id
    } catch {
      return false
    }
  })
  if (prior) {
    const status =
      prior.status === TransactionStatus.COMPLETED
        ? PaidAdRefundStatus.COMPLETED
        : PaidAdRefundStatus.PENDING
    await prisma.paidAdvertisement.update({
      where: { id: ad.id },
      data: { refundStatus: status, refundTransactionId: prior.id },
    })
    return { rejected: true, refundStatus: status, amount, already: true }
  }

  const requester = await prisma.user.findUnique({
    where: { id: requesterUserId },
    select: {
      id: true,
      piUid: true,
      piUsername: true,
      clientProfile: { select: { id: true } },
      doctorProfile: { select: { id: true } },
    },
  })

  const claimRow = await prisma.transaction.create({
    data: {
      userId: requesterUserId,
      type: TransactionType.REFUND,
      status: TransactionStatus.PENDING,
      amountTotal: amount,
      platformFee: 0,
      receiverAmount: 0,
      notes: JSON.stringify({
        purpose: 'PAID_AD_REFUND',
        adId: ad.id,
        rejectionReason,
        walletMode: 'processing',
      }),
    },
    select: { id: true },
  })
  await prisma.paidAdvertisement.update({
    where: { id: ad.id },
    data: { refundTransactionId: claimRow.id, refundAttempts: { increment: 1 } },
  })

  const fail = async (message: string): Promise<PaidAdRefundResult> => {
    await prisma.$transaction([
      prisma.transaction.update({
        where: { id: claimRow.id },
        data: {
          status: TransactionStatus.FAILED,
          notes: JSON.stringify({
            purpose: 'PAID_AD_REFUND',
            adId: ad.id,
            rejectionReason,
            failed: message,
          }),
        },
      }),
      prisma.paidAdvertisement.update({
        where: { id: ad.id },
        data: { refundStatus: PaidAdRefundStatus.FAILED, refundFailureReason: message },
      }),
    ])
    await notify(
      requesterUserId,
      '❌ تم رفض إعلانك — إعادة المبلغ قيد المعالجة',
      `تم رفض إعلانك «${ad.title}» — السبب: ${rejectionReason}. إعادة مبلغ ${amount.toFixed(4)} π تعذّرت مؤقتاً وستُعاد محاولتها، ولن يُخصم منها شيء.`,
      'PAID_AD_REJECTED_REFUND_FAILED',
      { adId: ad.id, amount, rejectionReason },
    )
    await notifyOwners(
      '⚠️ فشلت إعادة مبلغ إعلان مرفوض',
      `«${ad.title}» — ${amount.toFixed(4)} π بانتظار إعادة المحاولة من خانة مراجعة الإعلانات. السبب: ${message}`,
      'PAID_AD_REJECTED_REFUND_FAILED',
      { adId: ad.id, amount },
    )
    return {
      rejected: true,
      refundStatus: PaidAdRefundStatus.FAILED,
      amount,
      walletMode: 'failed',
      error: message,
    }
  }

  if (!requester) return fail('حساب صاحب الإعلان غير موجود')

  // Same payout route as appointment refunds: Pi A2U wallet first.
  if (requester.piUid) {
    const payout = await sendA2UPayout({
      uid: requester.piUid,
      amount,
      memo: 'MRI — إعادة مبلغ إعلان مرفوض',
      metadata: { purpose: 'PAID_AD_REFUND', adId: ad.id },
    })
    if (payout.ok && payout.mode === 'completed') {
      await finalizeRefund(ad, claimRow.id, amount, rejectionReason, 'completed', {
        piPaymentId: payout.piPaymentId,
        txHash: payout.txHash,
      })
      await notify(
        requesterUserId,
        '↩️ تم رفض إعلانك وأُعيد مبلغك كاملاً',
        `تم رفض إعلانك «${ad.title}» — السبب: ${rejectionReason}. أُعيد مبلغ ${amount.toFixed(4)} π كاملاً إلى محفظتك دون أي خصم.`,
        'PAID_AD_REJECTED_REFUNDED',
        { adId: ad.id, amount, rejectionReason, walletMode: 'completed' },
      )
      return { rejected: true, refundStatus: PaidAdRefundStatus.COMPLETED, amount, walletMode: 'completed' }
    }
    if (payout.ok && payout.mode === 'pending') {
      await prisma.transaction.update({
        where: { id: claimRow.id },
        data: {
          notes: JSON.stringify({
            purpose: 'PAID_AD_REFUND',
            adId: ad.id,
            rejectionReason,
            walletMode: 'pending',
            walletRefund: amount,
            piPaymentId: payout.piPaymentId,
            toAddress: payout.toAddress ?? null,
            piUsername: requester.piUsername,
          }),
        },
      })
      await notify(
        requesterUserId,
        '💸 تم رفض إعلانك — إعادة المبلغ قيد التحويل',
        `تم رفض إعلانك «${ad.title}» — السبب: ${rejectionReason}. مبلغ ${amount.toFixed(4)} π قيد التحويل إلى محفظتك كاملاً دون أي خصم.`,
        'PAID_AD_REJECTED_REFUND_PENDING',
        { adId: ad.id, amount, rejectionReason, walletMode: 'pending' },
      )
      await notifyOwners(
        '💸 إعادة مبلغ إعلان بانتظار تحويلك',
        `«${ad.title}» — أرسل ${amount.toFixed(4)} π من محفظة التطبيق إلى صاحب الإعلان ثم أدخل txid في قائمة الاستردادات المعلقة لإتمام الإعادة.`,
        'PAID_AD_REJECTED_REFUND_PENDING',
        { adId: ad.id, amount, href: '/owner/patient-refunds' },
      )
      return { rejected: true, refundStatus: PaidAdRefundStatus.PENDING, amount, walletMode: 'pending' }
    }
    // Wallet payout failed: fall through to credit balance.
  }

  // Fallback: credit balance, as appointment refunds do.
  if (requester.clientProfile) {
    await prisma.$transaction([
      prisma.clientProfile.update({
        where: { id: requester.clientProfile.id },
        data: { piCreditBalance: { increment: amount } },
      }),
    ])
    await finalizeRefund(ad, claimRow.id, amount, rejectionReason, 'credit', {})
    await notify(
      requesterUserId,
      '↩️ تم رفض إعلانك وأُعيد مبلغك كاملاً',
      `تم رفض إعلانك «${ad.title}» — السبب: ${rejectionReason}. أُضيف مبلغ ${amount.toFixed(4)} π كاملاً إلى رصيدك الائتماني دون أي خصم.`,
      'PAID_AD_REJECTED_REFUNDED',
      { adId: ad.id, amount, rejectionReason, walletMode: 'credit' },
    )
    return { rejected: true, refundStatus: PaidAdRefundStatus.COMPLETED, amount, walletMode: 'credit' }
  }
  if (requester.doctorProfile) {
    await prisma.doctorProfile.update({
      where: { id: requester.doctorProfile.id },
      data: { piBalance: { increment: amount } },
    })
    await finalizeRefund(ad, claimRow.id, amount, rejectionReason, 'credit', {})
    await notify(
      requesterUserId,
      '↩️ تم رفض إعلانك وأُعيد مبلغك كاملاً',
      `تم رفض إعلانك «${ad.title}» — السبب: ${rejectionReason}. أُضيف مبلغ ${amount.toFixed(4)} π كاملاً إلى رصيدك دون أي خصم.`,
      'PAID_AD_REJECTED_REFUNDED',
      { adId: ad.id, amount, rejectionReason, walletMode: 'credit' },
    )
    return { rejected: true, refundStatus: PaidAdRefundStatus.COMPLETED, amount, walletMode: 'credit' }
  }

  return fail('لا محفظة Pi ولا رصيد ائتماني لصاحب الإعلان')
}

async function finalizeRefund(
  ad: AdRow,
  transactionId: string,
  amount: number,
  rejectionReason: string,
  walletMode: 'completed' | 'credit',
  meta: { piPaymentId?: string; txHash?: string },
) {
  await prisma.$transaction([
    prisma.transaction.update({
      where: { id: transactionId },
      data: {
        status: TransactionStatus.COMPLETED,
        // Negative: the platform returns the whole amount, which was
        // recorded as platform fee at payment, and earns nothing.
        platformFee: -amount,
        receiverAmount: amount,
        txHash: meta.txHash ?? undefined,
        notes: JSON.stringify({
          purpose: 'PAID_AD_REFUND',
          adId: ad.id,
          rejectionReason,
          walletMode,
          piPaymentId: meta.piPaymentId ?? null,
          refundTransactionId: transactionId,
        }),
      },
    }),
    prisma.paidAdvertisement.update({
      where: { id: ad.id },
      data: {
        refundStatus: PaidAdRefundStatus.COMPLETED,
        refundAmount: amount,
        refundedAt: new Date(),
        refundFailureReason: null,
      },
    }),
  ])
}
