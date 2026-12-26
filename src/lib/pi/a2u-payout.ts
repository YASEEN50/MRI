import PiNetwork from 'pi-backend'
import {
  getPiNetworkApiKey,
  isPiPaymentsConfigured,
} from '@/lib/pi/pi-api-key'
import { piPaymentService } from '@/infrastructure/pi-network/pi-payment.service'
import { isValidPiWalletSeed, resolveA2UCompletionMode } from '@/lib/pi/a2u-mode'
import {
  cancelledPaymentMessage,
  extractLinkedTxid,
  isCancelledPaymentError,
  parseOngoingPaymentId,
  translateA2UError,
  type A2URecreateContext,
} from '@/lib/pi/a2u-errors'
import { deriveAppWalletAddress } from '@/lib/pi/app-wallet-address'

export { isValidPiWalletSeed, resolveA2UCompletionMode } from '@/lib/pi/a2u-mode'

export type A2UPayoutResult =
  | { ok: true; mode: 'completed'; piPaymentId: string; txHash: string; toAddress?: string }
  | { ok: true; mode: 'pending'; piPaymentId: string; toAddress?: string; message: string }
  | { ok: false; message: string }

function roundPi(n: number): number {
  return Math.round(n * 10000) / 10000
}

/**
 * Automatic A2U completion requires the app wallet private seed on the
 * server (PI_WALLET_PRIVATE_SEED in Vercel Production). The Pi Platform
 * API key alone can only create the payment; signing and submitting the
 * blockchain transaction needs the seed (official pi-apps/pi-nodejs flow:
 * createPayment -> submitPayment -> completePayment).
 */
export function getPiWalletPrivateSeed(): string | undefined {
  return process.env.PI_WALLET_PRIVATE_SEED?.trim() || undefined
}

export function isAutoA2UConfigured(): boolean {
  return !!getPiNetworkApiKey() && isValidPiWalletSeed(getPiWalletPrivateSeed())
}

export const AUTO_A2U_NOT_CONFIGURED_MSG =
  'الإرجاع الآلي غير مفعّل: أضف PI_WALLET_PRIVATE_SEED (سر محفظة تطبيق التست نت من Pi Developer Portal) في Vercel Production ثم أعد النشر. حتى ذلك الحين يبقى الإتمام يدويًا من قائمة الاستردادات المعلّقة.'

function getPiClient(): PiNetwork {
  const apiKey = getPiNetworkApiKey()
  const seed = getPiWalletPrivateSeed()
  if (!apiKey) throw new Error('PI_API_KEY missing')
  if (!seed) throw new Error(AUTO_A2U_NOT_CONFIGURED_MSG)
  return new PiNetwork(apiKey, seed)
}

// Pi blockchain sequence numbers allow only one A2U submission at a time
// per app wallet; serialize submissions in-process.
let queue: Promise<unknown> = Promise.resolve()
function serialized<T>(fn: () => Promise<T>): Promise<T> {
  const run = queue.then(fn, fn)
  queue = run.catch(() => undefined)
  return run
}

type PiPaymentDto = {
  identifier?: string
  amount?: number | string
  user_uid?: string
  memo?: string
  metadata?: Record<string, unknown> | null
  from_address?: string
  to_address?: string
  transaction?: { txid?: string } | null
  status?: {
    transaction_verified?: boolean
    developer_completed?: boolean
    cancelled?: boolean
    user_cancelled?: boolean
  }
  user?: { uid?: string; _uid?: string }
}

type PiClientWithPaymentOps = {
  getPayment: (paymentId: string) => Promise<PiPaymentDto>
  cancelPayment: (paymentId: string) => Promise<PiPaymentDto>
}

async function fetchPayment(piPaymentId: string): Promise<PiPaymentDto | null> {
  try {
    const pi = getPiClient() as unknown as PiClientWithPaymentOps
    return await pi.getPayment(piPaymentId)
  } catch {
    return null
  }
}

/**
 * A payment created while a different app wallet was connected can never
 * be signed by the seed now in Vercel: its from_address is fixed at
 * creation, and changing the connected wallet afterwards does not move
 * it. Per official pi-backend guidance, an incomplete payment with NO
 * blockchain transaction may be cancelled; no money has moved, so
 * cancelling and recreating it from the currently connected wallet
 * (whose seed is in Vercel) cannot double-pay. A payment with any
 * transaction, or already verified/completed, is never cancelled here.
 */
function isUnsubmittedFromOtherWallet(dto: PiPaymentDto | null): boolean {
  if (!dto) return false
  const seedAddress = deriveAppWalletAddress(getPiWalletPrivateSeed())
  if (!seedAddress || !dto.from_address || dto.from_address === seedAddress) {
    return false
  }
  if (dto.transaction?.txid) return false
  if (dto.status?.transaction_verified) return false
  if (dto.status?.developer_completed) return false
  return true
}

function isCancelledUnsubmitted(dto: PiPaymentDto | null): boolean {
  if (!dto) return false
  if (!dto.status?.cancelled && !dto.status?.user_cancelled) return false
  if (dto.transaction?.txid) return false
  if (dto.status?.transaction_verified) return false
  if (dto.status?.developer_completed) return false
  return true
}

/** Submit an already-created A2U payment on-chain and complete it. */
export async function submitAndCompleteA2U(
  piPaymentId: string,
  options?: { recreateIfCancelledMismatch?: boolean; recreate?: A2URecreateContext },
): Promise<
  | { ok: true; txHash: string; piPaymentId?: string }
  | { ok: false; message: string; cancelledSuperseded?: boolean }
> {
  void options
  if (!isAutoA2UConfigured()) return { ok: false, message: AUTO_A2U_NOT_CONFIGURED_MSG }

  // A cancelled unsubmitted payment can never be completed and has no
  // txid (transaction is null). Never submit/complete it, manually or
  // automatically: treat it as superseded and let the refund row
  // recreate it only after the too_many_cancelled_payments cooldown.
  // Same for an unsubmitted payment from a previously connected wallet:
  // cancel it (no transaction exists, so nothing was paid), then stop —
  // recreating immediately is what trips Pi's cancelled-payments limit.
  const dto = await fetchPayment(piPaymentId)
  // If Pi already completed this payment on-chain (e.g. finished during a
  // previous timeout or ongoing-payment path), reconcile immediately with
  // its linked txid instead of failing on re-submission.
  if (dto?.status?.developer_completed && dto.transaction?.txid) {
    return { ok: true as const, txHash: dto.transaction.txid }
  }
  if (isUnsubmittedFromOtherWallet(dto) || isCancelledUnsubmitted(dto)) {
    if (dto && !isCancelledUnsubmitted(dto)) {
      try {
        const pi = getPiClient() as unknown as PiClientWithPaymentOps
        await pi.cancelPayment(piPaymentId)
      } catch (err) {
        const raw = err instanceof Error ? err.message : 'فشل إلغاء دفع A2U غير المرسل'
        if (isCancelledPaymentError(raw)) {
          return { ok: false, message: cancelledPaymentMessage(), cancelledSuperseded: true }
        }
        return { ok: false, message: translateA2UError(raw) }
      }
    }
    return { ok: false, message: cancelledPaymentMessage(), cancelledSuperseded: true }
  }

  // Withdrawal payments belong to the automatic withdrawal engine;
  // submitting one here as well could pay it twice.
  if (dto?.metadata?.withdrawalId) {
    return { ok: false, message: 'توجد دفعة سحب جارية لهذا الحساب؛ أعد المحاولة بعد اكتمالها' }
  }

  return serialized(async () => {
    try {
      const pi = getPiClient()
      let txHash: string
      try {
        txHash = await pi.submitPayment(piPaymentId)
      } catch (err) {
        // Already submitted on-chain (e.g. completed via the ongoing
        // payment path): reconcile by completing with the linked txid
        // instead of submitting — and paying — a second time.
        const raw = err instanceof Error ? err.message : ''
        const linkedTxid = extractLinkedTxid(raw)
        if (!linkedTxid) throw err
        txHash = linkedTxid
      }
      await pi.completePayment(piPaymentId, txHash)
      return { ok: true as const, txHash }
    } catch (err) {
      const raw = err instanceof Error ? err.message : 'فشل إرسال A2U على الشبكة'
      console.error('[submitAndCompleteA2U]', piPaymentId, raw)
      if (isCancelledPaymentError(raw)) {
        return {
          ok: false as const,
          message: cancelledPaymentMessage(),
          cancelledSuperseded: true,
        }
      }
      return { ok: false as const, message: translateA2UError(raw) }
    }
  })
}

/**
 * Send π from app wallet to a Pi user (A2U).
 * With PI_WALLET_PRIVATE_SEED configured this completes automatically and
 * immediately (create -> submit on-chain -> complete). Without it, the
 * payment is created pending and must be completed manually by the owner;
 * the result says so explicitly instead of promising an automatic refund.
 */
export async function sendA2UPayout(input: {
  uid: string
  amount: number
  memo: string
  metadata?: Record<string, unknown>
  onOngoingCompleted?: (ongoing: { piPaymentId: string; txHash: string }) => Promise<void>
}): Promise<A2UPayoutResult> {
  const amount = roundPi(input.amount)
  if (amount < 0.0001) {
    return { ok: false, message: 'مبلغ A2U غير صالح' }
  }

  const createPayment = () =>
    piPaymentService.createA2UPayment({
      uid: input.uid,
      amount,
      memo: input.memo,
      metadata: input.metadata,
    })

  try {
    let payment: Awaited<ReturnType<typeof createPayment>>
    try {
      payment = await createPayment()
    } catch (err) {
      // Pi allows one ongoing A2U per user/app: complete THAT payment
      // first instead of creating a second, then retry this payout once.
      const raw = err instanceof Error ? err.message : ''
      const ongoingId = parseOngoingPaymentId(raw)
      if (!ongoingId) throw err
      // If the ongoing payment is this payout's own recreation (same
      // supersedesPaymentId), completing it IS this payout: never create
      // another one after it, or the refund would be paid twice.
      const ongoingDto = await fetchPayment(ongoingId)
      // Unknown ownership: never submit it blindly.
      if (!ongoingDto) return { ok: false, message: 'تعذر فحص دفعة A2U الجارية، أعد المحاولة لاحقاً' }
      const supersedes = input.metadata?.supersedesPaymentId
      const ongoingSupersedes = ongoingDto?.metadata?.supersedesPaymentId
      const ongoing = await submitAndCompleteA2U(ongoingId, {
        recreateIfCancelledMismatch: false,
      })
      if (!ongoing.ok) {
        // Cancelled/superseded ongoing payment: do not create a new one
        // now — recreation waits for the cancelled-payments cooldown,
        // scheduled by the refund row from this explicit message.
        return {
          ok: false,
          message: ongoing.cancelledSuperseded
            ? ongoing.message
            : `تعذر إكمال دفع A2U الجاري أولًا، فلم يُنشأ دفع جديد: ${ongoing.message}`,
        }
      } else if (
        typeof supersedes === 'string' &&
        supersedes &&
        ongoingSupersedes === supersedes
      ) {
        return {
          ok: true,
          mode: 'completed',
          piPaymentId: ongoingId,
          txHash: ongoing.txHash,
          toAddress: ongoingDto?.to_address,
        }
      }
      // Sync the earlier completed ongoing payment back to our database so
      // its refund row does not remain stuck PENDING in the queue.
      await input.onOngoingCompleted?.({ piPaymentId: ongoingId, txHash: ongoing.txHash }).catch(() => {})
      payment = await createPayment()
    }

    const completionMode = resolveA2UCompletionMode({
      paymentsConfigured: isPiPaymentsConfigured(),
      walletSeed: getPiWalletPrivateSeed(),
    })

    if (completionMode === 'simulate') {
      const txHash = `SIM_A2U_REFUND_${payment.paymentId}`
      await piPaymentService.completePayment(payment.paymentId, txHash)
      return {
        ok: true,
        mode: 'completed',
        piPaymentId: payment.paymentId,
        txHash,
        toAddress: payment.toAddress,
      }
    }

    if (completionMode === 'auto') {
      const submitted = await submitAndCompleteA2U(payment.paymentId)
      if (submitted.ok) {
        return {
          ok: true,
          mode: 'completed',
          piPaymentId: payment.paymentId,
          txHash: submitted.txHash,
          toAddress: payment.toAddress,
        }
      }
      return {
        ok: true,
        mode: 'pending',
        piPaymentId: payment.paymentId,
        toAddress: payment.toAddress,
        message: `تعذر الإتمام الآلي (${submitted.message})؛ سيُعاد تلقائيًا أو يُكمل يدويًا من قائمة الاستردادات المعلّقة.`,
      }
    }

    return {
      ok: true,
      mode: 'pending',
      piPaymentId: payment.paymentId,
      toAddress: payment.toAddress,
      message: AUTO_A2U_NOT_CONFIGURED_MSG,
    }
  } catch (err) {
    const raw = err instanceof Error ? err.message : 'فشل A2U'
    console.error('[sendA2UPayout]', raw)
    return { ok: false, message: translateA2UError(raw) }
  }
}

/** Complete a pending A2U payout after manual blockchain send (fallback). */
export async function completeA2UPayout(
  piPaymentId: string,
  txHash: string,
): Promise<
  { ok: true } | { ok: false; message: string; cancelledSuperseded?: boolean }
> {
  const hash = txHash.trim()
  if (!hash) return { ok: false, message: 'txid مطلوب' }

  // Never attempt to complete a cancelled payment, even with a manual
  // txid: Pi rejects it (cancelled_payment) and it has no transaction.
  // It is superseded; the refund row recreates it after the cooldown.
  const dto = await fetchPayment(piPaymentId)
  if (isCancelledUnsubmitted(dto)) {
    return { ok: false, message: cancelledPaymentMessage(), cancelledSuperseded: true }
  }

  try {
    await piPaymentService.completePayment(piPaymentId, hash)
    return { ok: true }
  } catch (err) {
    const raw = err instanceof Error ? err.message : 'فشل إتمام A2U'
    if (isCancelledPaymentError(raw)) {
      return { ok: false, message: cancelledPaymentMessage(), cancelledSuperseded: true }
    }
    return { ok: false, message: translateA2UError(raw) }
  }
}
