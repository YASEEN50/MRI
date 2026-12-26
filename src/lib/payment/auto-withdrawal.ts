// Fully automatic withdrawals (A2U) for every withdrawal request in the
// system — new requests, requests still pending, and requests an admin
// started by hand under the old manual-txid flow. Safe to run any number
// of times: every step is persisted before the next one, and the signed
// transaction is stored before it is sent, so a crash can never produce
// a second payment. No admin approval and no manual txid anywhere.
import { TransactionStatus, WithdrawalStatus, type WithdrawalRequest } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { isAutoA2UConfigured } from '@/lib/pi/a2u-payout'
import { piPayoutGateway, type PayoutGateway } from '@/lib/payment/auto-withdrawal-gateway'

const LEASE_MS = 5 * 60_000
const RETRY_MS = 10 * 60_000
const COOLDOWN_MS = 24 * 60 * 60_000
const OPEN = [WithdrawalStatus.PENDING, WithdrawalStatus.PROCESSING]
// Errors that retrying cannot fix. No money has moved when Pi returns them.
const PERMANENT = /missing_scope|user_not_found|invalid_uid/

export type PayoutOutcome = 'completed' | 'pending' | 'refunded' | 'skipped'

export function isAutoWithdrawalEnabled(): boolean {
  return process.env.WITHDRAWALS_AUTO !== 'false' && isAutoA2UConfigured()
}

export async function processAutoWithdrawal(
  id: string,
  gateway: PayoutGateway = piPayoutGateway,
): Promise<PayoutOutcome> {
  const now = new Date()
  // Exclusive lease: only one server instance works on a withdrawal at a time.
  const claimed = await prisma.withdrawalRequest.updateMany({
    where: {
      id,
      status: { in: OPEN },
      AND: [
        { OR: [{ lockedUntil: null }, { lockedUntil: { lt: now } }] },
        { OR: [{ nextRetryAt: null }, { nextRetryAt: { lte: now } }] },
      ],
    },
    data: { lockedUntil: new Date(now.getTime() + LEASE_MS), attempts: { increment: 1 } },
  })
  if (claimed.count === 0) return 'skipped'

  const wr = await prisma.withdrawalRequest.findUniqueOrThrow({ where: { id } })

  try {
    await prisma.withdrawalRequest.update({ where: { id }, data: { status: WithdrawalStatus.PROCESSING } })
    return await advance(wr, gateway)
  } catch (err) {
    const message = (err instanceof Error ? err.message : String(err)).slice(0, 300)
    console.error('[auto-withdrawal]', id, message)
    const delay = message.includes('too_many_cancelled_payments') ? COOLDOWN_MS : RETRY_MS
    await release(id, { nextRetryAt: new Date(Date.now() + delay), rejectionReason: message })
    return 'pending'
  }
}

async function release(id: string, data: Record<string, unknown> = {}) {
  await prisma.withdrawalRequest.update({ where: { id }, data: { lockedUntil: null, ...data } })
}

async function advance(wr: WithdrawalRequest, gateway: PayoutGateway): Promise<PayoutOutcome> {
  const amount = Number(wr.amount)

  // 1) Create the Pi payment, or adopt the one created just before a crash
  //    or by an admin under the old manual flow.
  let paymentId = wr.piPaymentId
  if (!paymentId) {
    paymentId = (await gateway.findOpen(wr.id))?.identifier ?? null
    if (!paymentId) {
      try {
        paymentId = await gateway.create({
          uid: wr.piUid,
          amount,
          memo: `MRI withdrawal ${wr.id.slice(0, 8)}`,
          metadata: { withdrawalId: wr.id, doctorId: wr.doctorId },
        })
      } catch (err) {
        const message = err instanceof Error ? err.message : ''
        if (PERMANENT.test(message)) return refund(wr, message)
        throw err
      }
    }
    await prisma.withdrawalRequest.update({ where: { id: wr.id }, data: { piPaymentId: paymentId } })
  }

  const payment = await gateway.get(paymentId)
  if (
    payment.direction !== 'app_to_user' ||
    payment.user_uid !== wr.piUid ||
    Math.abs(payment.amount - amount) > 0.0001 ||
    (payment.metadata?.withdrawalId !== undefined && payment.metadata.withdrawalId !== wr.id)
  ) {
    throw new Error('Pi payment does not match the withdrawal; manual review needed')
  }
  if (payment.transaction?.txid) {
    return finish(wr, paymentId, payment.transaction.txid, gateway, !!payment.status.developer_completed)
  }

  // 2) A transaction was already signed: find out what happened to it first.
  if (wr.signedXdr && wr.signedTxHash) {
    const state = await gateway.chainStatus(wr.signedXdr, wr.signedTxHash, payment.network)
    if (state === 'success') return finish(wr, paymentId, wr.signedTxHash, gateway, false)
    if (state === 'unknown') {
      // Re-sending the identical transaction can never pay twice.
      await gateway.submit(wr.signedXdr, payment.network)
      return finish(wr, paymentId, wr.signedTxHash, gateway, false)
    }
    // failed / dead: it moved nothing and never will.
    await prisma.withdrawalRequest.update({
      where: { id: wr.id },
      data: { signedXdr: null, signedTxHash: null },
    })
  } else {
    // Nothing signed by this engine yet. A transfer sent by hand under the
    // old flow carries the payment identifier as memo; if it already
    // landed, that is the payout and a second send would double-pay.
    const sentHash = await gateway.findSentTx(payment)
    if (sentHash) return finish(wr, paymentId, sentHash, gateway, false)
  }

  if (payment.status.cancelled || payment.status.user_cancelled) {
    return refund(wr, 'ألغت Pi عملية الدفع')
  }

  // 3) Sign, persist, then send.
  const signed = await gateway.sign(payment)
  await prisma.withdrawalRequest.update({
    where: { id: wr.id },
    data: { signedXdr: signed.xdr, signedTxHash: signed.hash, toAddress: payment.to_address },
  })
  await gateway.submit(signed.xdr, payment.network)
  return finish(wr, paymentId, signed.hash, gateway, false)
}

async function finish(
  wr: WithdrawalRequest,
  paymentId: string,
  txid: string,
  gateway: PayoutGateway,
  alreadyCompleted: boolean,
): Promise<PayoutOutcome> {
  if (!alreadyCompleted) await gateway.complete(paymentId, txid)

  const won = await prisma.$transaction(async (db) => {
    const done = await db.withdrawalRequest.updateMany({
      where: { id: wr.id, status: { in: OPEN } },
      data: {
        status: WithdrawalStatus.COMPLETED,
        txHash: txid,
        lockedUntil: null,
        nextRetryAt: null,
        rejectionReason: null,
      },
    })
    if (done.count === 0) return false
    if (wr.transactionId) {
      await db.transaction.update({
        where: { id: wr.transactionId },
        data: { status: TransactionStatus.COMPLETED, txHash: txid },
      })
    }
    return true
  })
  if (won) {
    await notify(
      wr,
      '✅ تم تحويل المستحقات',
      `وصل ${Number(wr.amount).toFixed(4)} π إلى محفظتك`,
      'WITHDRAWAL_COMPLETED',
    )
  }
  return 'completed'
}

/** Only reached when nothing was sent. The conditional update makes it happen once. */
async function refund(wr: WithdrawalRequest, reason: string): Promise<PayoutOutcome> {
  const won = await prisma.$transaction(async (db) => {
    const done = await db.withdrawalRequest.updateMany({
      where: { id: wr.id, status: { in: OPEN } },
      data: {
        status: WithdrawalStatus.FAILED,
        rejectionReason: reason.slice(0, 300),
        lockedUntil: null,
        nextRetryAt: null,
      },
    })
    if (done.count === 0) return false
    await db.doctorProfile.update({
      where: { id: wr.doctorId },
      data: { piBalance: { increment: Number(wr.amount) } },
    })
    if (wr.transactionId) {
      await db.transaction.update({ where: { id: wr.transactionId }, data: { status: TransactionStatus.FAILED } })
    }
    return true
  })
  if (won) {
    await notify(
      wr,
      '❌ تعذر السحب',
      `أُعيد ${Number(wr.amount).toFixed(4)} π إلى رصيدك`,
      'WITHDRAWAL_REJECTED',
    )
  }
  return 'refunded'
}

async function notify(wr: WithdrawalRequest, title: string, body: string, type: string) {
  await prisma.notification.create({
    data: {
      userId: wr.userId,
      title,
      body,
      type,
      data: { withdrawalId: wr.id },
    },
  }).catch(() => {})
}

/**
 * Retry sweep, one at a time: the app wallet has a single sequence number.
 * Covers every open withdrawal request; pass userId to sweep only one
 * doctor's requests (used when that doctor opens the withdrawals page).
 */
export async function processDueWithdrawals(limit = 5, userId?: string) {
  if (!isAutoWithdrawalEnabled()) return { processed: 0, outcomes: [] as PayoutOutcome[] }
  const now = new Date()
  const rows = await prisma.withdrawalRequest.findMany({
    where: {
      status: { in: OPEN },
      ...(userId ? { userId } : {}),
      OR: [{ nextRetryAt: null }, { nextRetryAt: { lte: now } }],
    },
    orderBy: { updatedAt: 'asc' },
    take: limit,
    select: { id: true },
  })
  const outcomes: PayoutOutcome[] = []
  for (const row of rows) outcomes.push(await processAutoWithdrawal(row.id))
  return { processed: outcomes.length, outcomes }
}
