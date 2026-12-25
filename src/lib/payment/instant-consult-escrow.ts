import { TransactionStatus, TransactionType } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { settleDoctorPayment, splitDoctorPaymentWithConfig } from '@/lib/payment/platform-fee'
import {
  buildInstantConsultRefundMessage,
  splitInstantConsultRefund,
} from '@/lib/payment/instant-consult-refund-split'
import { sendA2UPayout } from '@/lib/pi/a2u-payout'
import {
  cancelledPaymentMessage,
  formatRetryAtRiyadh,
  isCancelledPaymentError,
  isTooManyCancelledPayments,
  nextCancelledPaymentsRetryAt,
  tooManyCancelledMessage,
} from '@/lib/pi/a2u-errors'
import { mapPatientRefundRow } from '@/lib/payment/refund-queue'
export { mapPatientRefundRow } from '@/lib/payment/refund-queue'

function parseNotes(notes: string | null): Record<string, unknown> {
  try {
    return JSON.parse(notes ?? '{}') as Record<string, unknown>
  } catch {
    return {}
  }
}

function txNotes(payload: Record<string, unknown>) {
  return JSON.stringify(payload)
}

export async function findInstantConsultTransaction(instantConsultId: string) {
  const request = await prisma.instantConsultRequest.findUnique({
    where: { id: instantConsultId },
    select: { transactionId: true },
  })

  if (request?.transactionId) {
    const byId = await prisma.transaction.findUnique({
      where: { id: request.transactionId },
    })
    if (byId) return byId
  }

  return prisma.transaction.findFirst({
    where: {
      type: TransactionType.INSTANT_CONSULT,
      status: { in: [TransactionStatus.COMPLETED, TransactionStatus.REFUNDED] },
      notes: { contains: instantConsultId },
    },
    orderBy: { createdAt: 'desc' },
  })
}

/** Pay doctor only after the consult is accepted (escrow until accept). */
export async function settleInstantConsultOnAccept(instantConsultId: string): Promise<void> {
  const request = await prisma.instantConsultRequest.findUnique({
    where: { id: instantConsultId },
    select: { doctorId: true, fee: true },
  })

  const tx = await findInstantConsultTransaction(instantConsultId)
  if (!tx || tx.status !== TransactionStatus.COMPLETED) return

  const doctorId = request?.doctorId ?? tx.doctorId
  if (doctorId && !tx.doctorId) {
    await prisma.transaction.update({
      where: { id: tx.id },
      data: { doctorId },
    })
    tx.doctorId = doctorId
  }

  const meta = parseNotes(tx.notes)
  if (meta.doctorSettled === true) return

  const totalFee = Number(request?.fee ?? tx.amountTotal)
  const { platformFee, receiverAmount } = await splitDoctorPaymentWithConfig(totalFee)

  await settleDoctorPayment({
    id: tx.id,
    doctorId: tx.doctorId,
    receiverAmount,
    platformFee,
    amountTotal: totalFee,
  })
  await prisma.transaction.update({
    where: { id: tx.id },
    data: { notes: txNotes({ ...meta, doctorSettled: true }) },
  })
}

export type InstantConsultRefundResult = {
  refunded: boolean
  amount?: number
  already?: boolean
  creditRefund?: number
  walletRefund?: number
  walletMode?: 'completed' | 'pending' | 'skipped'
}

/**
 * Refund instant consult: credit portion → piCreditBalance; Pi portion → A2U wallet when possible.
 */
export async function refundInstantConsultPayment(
  instantConsultId: string,
): Promise<InstantConsultRefundResult> {
  const request = await prisma.instantConsultRequest.findUnique({
    where: { id: instantConsultId },
    include: {
      client: {
        select: {
          id: true,
          userId: true,
          user: { select: { piUid: true, piUsername: true } },
        },
      },
    },
  })
  if (!request?.isPaid) return { refunded: false, already: true }

  const tx = await findInstantConsultTransaction(instantConsultId)

  const existingRefund = await prisma.transaction.findFirst({
    where: {
      type: TransactionType.REFUND,
      status: { in: [TransactionStatus.COMPLETED, TransactionStatus.PENDING] },
      notes: { contains: instantConsultId },
    },
  })
  if (existingRefund || tx?.status === TransactionStatus.REFUNDED) {
    return { refunded: false, already: true }
  }

  const meta = tx ? parseNotes(tx.notes) : {}
  const fee = Number(request.fee)
  const creditApplied = Number(request.creditApplied ?? 0)
  const paidWithCreditOnly = meta.paidWithCredit === true

  let split = splitInstantConsultRefund({
    fee,
    creditApplied,
    piTransactionTotal: tx ? Number(tx.amountTotal) : null,
    paidWithCreditOnly,
  })

  const pendingRefund = await prisma.transaction.create({
    data: {
      userId: request.client.userId,
      doctorId: tx?.doctorId ?? null,
      type: TransactionType.REFUND,
      status: TransactionStatus.PENDING,
      amountTotal: fee,
      platformFee: 0,
      receiverAmount: 0,
      notes: txNotes({
        purpose: 'INSTANT_CONSULT_REFUND',
        instantConsultId,
        originalTransactionId: tx?.id ?? null,
        creditApplied,
        creditRefund: split.creditRefund,
        walletRefund: split.walletRefund,
        walletMode: 'processing',
        piUsername: request.client.user.piUsername,
      }),
    },
  })

  let walletMode: 'completed' | 'pending' | 'skipped' = 'skipped'
  let a2uMeta: Record<string, unknown> = {}

  const piUid = request.client.user.piUid
  if (split.walletRefund > 0.0001 && piUid) {
    const payout = await sendA2UPayout({
      uid: piUid,
      amount: split.walletRefund,
      memo: 'MRI — استرداد استشارة فورية',
      metadata: {
        purpose: 'INSTANT_CONSULT_REFUND',
        instantConsultId,
        refundTransactionId: pendingRefund.id,
      },
      onOngoingCompleted: async ({ piPaymentId: doneId, txHash: doneTxHash }) => {
        await reconcileCompletedA2URefundRow(doneId, doneTxHash)
      },
    })

    if (payout.ok && payout.mode === 'completed') {
      walletMode = 'completed'
      a2uMeta = {
        piPaymentId: payout.piPaymentId,
        txHash: payout.txHash,
        toAddress: payout.toAddress ?? null,
      }
    } else if (payout.ok && payout.mode === 'pending') {
      walletMode = 'pending'
      a2uMeta = {
        piPaymentId: payout.piPaymentId,
        toAddress: payout.toAddress ?? null,
        failureReason: payout.message,
        retryable: true,
      }
    } else {
      // Wallet-paid portion stays wallet-bound: PENDING + retryable,
      // never silently converted to internal credit / COMPLETED.
      walletMode = 'pending'
      a2uMeta = { failureReason: payout.message, retryable: true }
    }
  } else if (split.walletRefund > 0.0001) {
    walletMode = 'pending'
    a2uMeta = { failureReason: 'MISSING_PI_UID', retryable: true }
  }

  const receiver = tx ? Number(tx.receiverAmount) : 0
  const refundStatus =
    walletMode === 'pending' ? TransactionStatus.PENDING : TransactionStatus.COMPLETED

  await prisma.$transaction(async (db) => {
    if (meta.doctorSettled === true && tx?.doctorId && receiver > 0) {
      const doctor = await db.doctorProfile.findUnique({
        where: { id: tx.doctorId },
        select: { piBalance: true },
      })
      const clawback = Math.min(receiver, Number(doctor?.piBalance ?? 0))
      if (clawback > 0) {
        await db.doctorProfile.update({
          where: { id: tx.doctorId },
          data: { piBalance: { decrement: clawback } },
        })
      }
    }

    if (split.creditRefund > 0.0001) {
      await db.clientProfile.update({
        where: { id: request.clientId },
        data: { piCreditBalance: { increment: split.creditRefund } },
      })
    }

    await db.transaction.update({
      where: { id: pendingRefund.id },
      data: {
        status: refundStatus,
        receiverAmount: split.walletRefund + split.creditRefund,
        txHash: (a2uMeta.txHash as string | undefined) ?? undefined,
        notes: txNotes({
          purpose: 'INSTANT_CONSULT_REFUND',
          instantConsultId,
          originalTransactionId: tx?.id ?? null,
          creditApplied,
          creditRefund: split.creditRefund,
          walletRefund: split.walletRefund,
          walletMode,
          piUsername: request.client.user.piUsername,
          refundTransactionId: pendingRefund.id,
          ...a2uMeta,
        }),
      },
    })

    if (tx) {
      await db.transaction.update({
        where: { id: tx.id },
        data: { status: TransactionStatus.REFUNDED },
      })
    }
  })

  const body = buildInstantConsultRefundMessage(split, walletMode)

  await prisma.notification.create({
    data: {
      userId: request.client.userId,
      title: walletMode === 'pending' ? '💸 استرداد قيد التحويل' : '💰 تم استرداد المبلغ',
      body,
      type: meta.purpose === 'PAID_AD_REFUND' ? 'PAID_AD_REJECTED_REFUNDED' : meta.purpose === 'APPOINTMENT_REFUND' ? 'APPOINTMENT_REFUNDED' : 'INSTANT_CONSULT_REFUNDED',
      data: {
        instantConsultId,
        amount: fee,
        creditRefund: split.creditRefund,
        walletRefund: split.walletRefund,
        walletMode,
      },
    },
  })

  return {
    refunded: true,
    amount: fee,
    creditRefund: split.creditRefund,
    walletRefund: split.walletRefund,
    walletMode,
  }
}

export async function linkInstantConsultTransaction(
  instantConsultId: string,
  transactionId: string,
): Promise<void> {
  await prisma.instantConsultRequest.update({
    where: { id: instantConsultId },
    data: { transactionId },
  })
}

export async function listPendingPatientRefunds() {
  const rows = await prisma.transaction.findMany({
    where: {
      type: TransactionType.REFUND,
      status: TransactionStatus.PENDING,
      OR: [
        { notes: { contains: 'INSTANT_CONSULT_REFUND' } },
        { notes: { contains: 'APPOINTMENT_REFUND' } },
        { notes: { contains: 'PAID_AD_REFUND' } },
      ],
    },
    orderBy: { createdAt: 'desc' },
    take: 50,
    include: {
      user: { select: { piUsername: true, email: true } },
    },
  })
  return rows.map(mapPatientRefundRow)
}

export async function completePatientRefundByAdmin(
  transactionId: string,
  txHash: string,
): Promise<{ ok: true } | { ok: false; message: string }> {
  const row = await prisma.transaction.findUnique({
    where: { id: transactionId },
    include: { user: { select: { id: true, piUid: true, piUsername: true } } },
  })
  if (!row || row.type !== TransactionType.REFUND || row.status !== TransactionStatus.PENDING) {
    return { ok: false, message: 'طلب الاسترداد غير موجود أو مكتمل' }
  }

  let alreadyCompletedOnChain = false
  let meta = parseNotes(row.notes)
  let piPaymentId = meta.piPaymentId as string | undefined

  // Pi's too_many_cancelled_payments limit has no published duration.
  // Automatic attempts stop until the persisted nextRetryAt; opening the
  // refunds page after that time is the scheduled safe retry. A manual
  // txid completion of an ACTIVE payment creates and cancels nothing,
  // so it bypasses this. But a superseded/cancelled payment has no
  // active piPaymentId and must be recreated, so a manual txid cannot
  // bypass the cooldown for it either.
  if (!txHash.trim() || !piPaymentId) {
    const storedRetryAt =
      typeof meta.nextRetryAt === 'string' ? new Date(meta.nextRetryAt) : null
    const previousFailure =
      typeof meta.failureReason === 'string' ? meta.failureReason : ''
    if (!storedRetryAt && isTooManyCancelledPayments(previousFailure)) {
      // Rows blocked before this cooldown existed: schedule from the
      // failure's own update time instead of probing Pi once more.
      const attempt = Number(meta.cancelledPaymentsAttempt ?? 0) + 1
      const nextRetryAt = nextCancelledPaymentsRetryAt(row.updatedAt, attempt)
      if (nextRetryAt.getTime() > Date.now()) {
        const message = tooManyCancelledMessage(nextRetryAt)
        await prisma.transaction.updateMany({
          where: { id: transactionId, status: TransactionStatus.PENDING, notes: row.notes },
          data: {
            notes: txNotes({
              ...meta,
              walletMode: 'pending',
              failureReason: message,
              retryable: true,
              cancelledPaymentsAttempt: attempt,
              nextRetryAt: nextRetryAt.toISOString(),
            }),
          },
        })
        return { ok: false, message }
      }
    } else if (storedRetryAt && storedRetryAt.getTime() > Date.now()) {
      return {
        ok: false,
        message: `إعادة المحاولة موقوفة مؤقتًا بسبب حد الدفعات الملغية عند Pi؛ المحاولة الآلية التالية بعد ${formatRetryAtRiyadh(storedRetryAt)} بتوقيت الرياض عند فتح صفحة الاستردادات. لم يُنشأ أو يُلغَ دفع جديد ولم يتحرك مبلغ.`,
      }
    }
  }

  // Rows already failed with cancelled_payment (raw JSON persisted
  // before this fix): supersede in the database only — no Pi attempt —
  // and recreate once the cooldown from that failure has elapsed.
  {
    const previousFailure =
      typeof meta.failureReason === 'string' ? meta.failureReason : ''
    if (piPaymentId && isCancelledPaymentError(previousFailure)) {
      const attempt = Number(meta.cancelledPaymentsAttempt ?? 0) + 1
      const nextRetryAt = nextCancelledPaymentsRetryAt(row.updatedAt, attempt)
      if (nextRetryAt.getTime() > Date.now()) {
        const message = cancelledPaymentMessage(nextRetryAt)
        await prisma.transaction.updateMany({
          where: { id: transactionId, status: TransactionStatus.PENDING, notes: row.notes },
          data: {
            notes: txNotes({
              ...meta,
              piPaymentId: null,
              supersededPiPaymentId: piPaymentId,
              walletMode: 'pending',
              failureReason: message,
              retryable: true,
              cancelledPaymentsAttempt: attempt,
              nextRetryAt: nextRetryAt.toISOString(),
            }),
          },
        })
        return { ok: false, message }
      }
      meta = { ...meta, piPaymentId: null, supersededPiPaymentId: piPaymentId }
      piPaymentId = undefined
    }
  }

  // Atomic claim for BOTH paths (existing piPaymentId auto-submit and
  // recreate-and-send): exact-notes updateMany means a double click, a
  // second tab, or auto-on-open racing the button can only win once, so
  // the same refund can never be submitted twice. Every failure below
  // restores the row to pending with an explicit persisted reason.
  const claimed = await prisma.transaction.updateMany({
    where: { id: transactionId, status: TransactionStatus.PENDING, notes: row.notes },
    data: { notes: txNotes({ ...meta, walletMode: 'processing', retryStartedAt: new Date().toISOString() }) },
  })
  if (claimed.count === 0) return { ok: false, message: 'الاسترداد قيد المعالجة الآن، حدّث القائمة' }

  const failPending = async (
    message: string,
    extra?: Record<string, unknown>,
    opts?: { cancelledSuperseded?: boolean },
  ) => {
    let failureReason = message
    let cooldown: Record<string, unknown> = {}
    const superseded =
      opts?.cancelledSuperseded === true || isCancelledPaymentError(message)
    if (isTooManyCancelledPayments(message) || superseded) {
      const attempt = Number(meta.cancelledPaymentsAttempt ?? 0) + 1
      const nextRetryAt = nextCancelledPaymentsRetryAt(new Date(), attempt)
      failureReason = superseded
        ? cancelledPaymentMessage(nextRetryAt)
        : tooManyCancelledMessage(nextRetryAt)
      cooldown = {
        cancelledPaymentsAttempt: attempt,
        nextRetryAt: nextRetryAt.toISOString(),
        // Superseded cancelled payment is no longer the active payment:
        // recreation after the cooldown creates a fresh one instead of
        // ever completing the cancelled id again.
        ...(superseded && piPaymentId
          ? { piPaymentId: null, supersededPiPaymentId: piPaymentId }
          : {}),
      }
    }
    await prisma.transaction.update({
      where: { id: transactionId },
      data: {
        status: TransactionStatus.PENDING,
        notes: txNotes({
          ...meta,
          ...extra,
          ...cooldown,
          walletMode: 'pending',
          failureReason,
          retryable: true,
        }),
      },
    })
    return { ok: false as const, message: failureReason }
  }

  if (!piPaymentId) {
    // Retryable pending claim whose A2U creation failed (or piUid was
    // missing): create the payout now instead of dead-ending the queue.
    if (!row.user?.piUid) {
      return failPending('لا معرف Pi للمستلم بعد؛ الاسترداد باقٍ معلّقًا ظاهرًا ولم يتحول لرصيد داخلي')
    }
    const amount = Number(meta.walletRefund ?? row.amountTotal)
    const payout = await sendA2UPayout({
      uid: row.user.piUid,
      amount,
      memo: 'MRI — استرداد',
      metadata: {
        purpose: String(meta.purpose ?? 'REFUND_RETRY'),
        appointmentId: String(meta.appointmentId ?? row.appointmentId ?? ''),
        instantConsultId: String(meta.instantConsultId ?? ''),
        adId: String(meta.adId ?? ''),
        refundTransactionId: transactionId,
        ...(typeof meta.supersededPiPaymentId === 'string'
          ? { supersedesPaymentId: meta.supersededPiPaymentId }
          : {}),
      },
    })
    if (!payout.ok) {
      return failPending(`تعذرت إعادة المحاولة وبقي الاسترداد معلّقًا ظاهرًا: ${payout.message}`)
    }
    meta = { ...meta, piPaymentId: payout.piPaymentId, toAddress: payout.toAddress ?? null, walletRefund: amount }
    piPaymentId = payout.piPaymentId
    if (payout.mode === 'pending') {
      // Created on Pi but not submitted: keep the new piPaymentId on the
      // row so the next auto attempt submits THIS payment instead of
      // creating (and potentially paying) a second one.
      return failPending(payout.message)
    }
    // Completed on-chain: fall through to mark the row completed with txHash.
    txHash = payout.txHash
    alreadyCompletedOnChain = true
  }

  const { completeA2UPayout, submitAndCompleteA2U } = await import('@/lib/pi/a2u-payout')
  // No txHash supplied: try automatic on-chain submission first.
  let effectiveTxHash = txHash.trim()
  if (alreadyCompletedOnChain) {
    // sendA2UPayout already submitted + completed on-chain.
  } else if (!effectiveTxHash) {
    // Automatic completion: sign + submit + complete with the app-wallet
    // seed, no owner txid. Missing seed or insufficient wallet balance
    // surfaces here as an explicit persisted reason, row stays pending.
    const auto = await submitAndCompleteA2U(piPaymentId, {
      // The row itself knows the recipient and amount; recreation after
      // cancelling an unsubmitted previous-wallet payment must not depend
      // on Pi's DTO field names (user._uid, not user.uid).
      recreate: {
        uid: row.user?.piUid,
        amount: Number(meta.walletRefund ?? row.amountTotal),
      },
    })
    if (!auto.ok) return failPending(auto.message, undefined, { cancelledSuperseded: auto.cancelledSuperseded })
    effectiveTxHash = auto.txHash
    if (auto.piPaymentId && auto.piPaymentId !== piPaymentId) {
      meta = { ...meta, piPaymentId: auto.piPaymentId, supersededPiPaymentId: piPaymentId }
      piPaymentId = auto.piPaymentId
    }
  } else {
    const done = await completeA2UPayout(piPaymentId, effectiveTxHash)
    if (!done.ok) return failPending(done.message, undefined, { cancelledSuperseded: done.cancelledSuperseded })
  }

  await prisma.$transaction(async (db) => {
    await db.transaction.update({
      where: { id: transactionId },
      data: {
        status: TransactionStatus.COMPLETED,
        txHash: effectiveTxHash,
        notes: txNotes({ ...meta, walletMode: 'completed', completedAt: new Date().toISOString() }),
      },
    })
    if (meta.purpose === 'PAID_AD_REFUND' && typeof meta.adId === 'string') {
      await db.paidAdvertisement.updateMany({
        where: { id: meta.adId, refundStatus: 'PENDING' },
        data: { refundStatus: 'COMPLETED', refundedAt: new Date(), refundFailureReason: null },
      })
    }
  })

  if (row.userId) {
    await prisma.notification.create({
      data: {
        userId: row.userId,
        title: '✅ وصل الاسترداد إلى محفظة Pi',
        body: `تم تحويل ${Number(meta.walletRefund ?? row.amountTotal).toFixed(4)} π إلى محفظتك`,
        type: meta.purpose === 'PAID_AD_REFUND' ? 'PAID_AD_REJECTED_REFUNDED' : meta.purpose === 'APPOINTMENT_REFUND' ? 'APPOINTMENT_REFUNDED' : 'INSTANT_CONSULT_REFUNDED',
        data: {
          transactionId,
          instantConsultId: String(meta.instantConsultId ?? ''),
          appointmentId: String(meta.appointmentId ?? row.appointmentId ?? ''),
          adId: String(meta.adId ?? ''),
          purpose: String(meta.purpose ?? ''),
        },
      },
    })
  }

  return { ok: true }
}

/**
 * Reconcile a PENDING refund row whose A2U payment has already completed
 * on-chain (for example, completed while clearing an ongoing_payment_found
 * error for a newer refund). Idempotent via status: PENDING atomic claim.
 */
export async function reconcileCompletedA2URefundRow(
  piPaymentId: string,
  txHash: string,
): Promise<boolean> {
  if (!piPaymentId || !txHash) return false
  const candidates = await prisma.transaction.findMany({
    where: {
      type: TransactionType.REFUND,
      status: TransactionStatus.PENDING,
      notes: { contains: piPaymentId },
    },
    take: 10,
  })
  const row = candidates.find((c) => parseNotes(c.notes).piPaymentId === piPaymentId)
  if (!row) return false
  const meta = parseNotes(row.notes)
  const completed = await prisma.$transaction(async (db) => {
    const claimed = await db.transaction.updateMany({
      where: { id: row.id, status: TransactionStatus.PENDING },
      data: {
        status: TransactionStatus.COMPLETED,
        txHash,
        notes: txNotes({
          ...meta,
          walletMode: 'completed',
          completedAt: new Date().toISOString(),
          reconciledFromOngoing: true,
        }),
      },
    })
    if (claimed.count === 0) return false
    if (meta.purpose === 'PAID_AD_REFUND' && typeof meta.adId === 'string') {
      await db.paidAdvertisement.updateMany({
        where: { id: meta.adId, refundStatus: 'PENDING' },
        data: { refundStatus: 'COMPLETED', refundedAt: new Date(), refundFailureReason: null },
      })
    }
    if (
      meta.purpose === 'APPOINTMENT_REFUND' &&
      meta.partial !== true &&
      Array.isArray(meta.originalTransactionIds) &&
      meta.originalTransactionIds.length > 0
    ) {
      await db.transaction.updateMany({
        where: {
          id: { in: meta.originalTransactionIds.filter((x): x is string => typeof x === 'string') },
          status: TransactionStatus.COMPLETED,
        },
        data: { status: TransactionStatus.REFUNDED },
      })
    }
    return true
  })
  if (completed && row.userId) {
    await prisma.notification.create({
      data: {
        userId: row.userId,
        title: '✅ وصل الاسترداد إلى محفظة Pi',
        body: `تم تحويل ${Number(meta.walletRefund ?? row.amountTotal).toFixed(4)} π إلى محفظتك`,
        type: meta.purpose === 'PAID_AD_REFUND'
          ? 'PAID_AD_REJECTED_REFUNDED'
          : meta.purpose === 'APPOINTMENT_REFUND'
            ? 'APPOINTMENT_REFUNDED'
            : 'INSTANT_CONSULT_REFUNDED',
        data: {
          transactionId: row.id,
          instantConsultId: String(meta.instantConsultId ?? ''),
          appointmentId: String(meta.appointmentId ?? row.appointmentId ?? ''),
          adId: String(meta.adId ?? ''),
          purpose: String(meta.purpose ?? ''),
        },
      },
    }).catch(() => {})
  }
  return completed
}

/**
 * Automatic completion sweep for the pending refund queue: when the
 * app-wallet seed is configured, every pending row is signed, submitted
 * and completed on-chain with no owner txid. Runs sequentially (Pi
 * sequence numbers allow one submission at a time per wallet); each row
 * is atomically claimed inside completePatientRefundByAdmin, so a sweep
 * racing a button click or a second tab cannot pay twice. Failures stay
 * pending with their explicit reason persisted on the row.
 */
export async function autoCompletePendingPatientRefunds(): Promise<{
  configured: boolean
  attempted: number
  completed: number
  failed: { id: string; message: string }[]
  message?: string
}> {
  const { isAutoA2UConfigured, AUTO_A2U_NOT_CONFIGURED_MSG } = await import('@/lib/pi/a2u-payout')
  if (!isAutoA2UConfigured()) {
    return { configured: false, attempted: 0, completed: 0, failed: [], message: AUTO_A2U_NOT_CONFIGURED_MSG }
  }
  const rows = await listPendingPatientRefunds()
  let completed = 0
  const failed: { id: string; message: string }[] = []
  for (const row of rows) {
    const result = await completePatientRefundByAdmin(row.id, '')
    if (result.ok) completed += 1
    else failed.push({ id: row.id, message: result.message })
  }
  return { configured: true, attempted: rows.length, completed, failed }
}
