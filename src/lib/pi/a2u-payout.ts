import PiNetwork from 'pi-backend'
import {
  getPiNetworkApiKey,
  isPiPaymentsConfigured,
} from '@/lib/pi/pi-api-key'
import { piPaymentService } from '@/infrastructure/pi-network/pi-payment.service'
import { isValidPiWalletSeed, resolveA2UCompletionMode } from '@/lib/pi/a2u-mode'
import {
  extractLinkedTxid,
  parseOngoingPaymentId,
  translateA2UError,
} from '@/lib/pi/a2u-errors'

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

/** Submit an already-created A2U payment on-chain and complete it. */
export async function submitAndCompleteA2U(
  piPaymentId: string,
): Promise<{ ok: true; txHash: string } | { ok: false; message: string }> {
  if (!isAutoA2UConfigured()) return { ok: false, message: AUTO_A2U_NOT_CONFIGURED_MSG }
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
      const ongoing = await submitAndCompleteA2U(ongoingId)
      if (!ongoing.ok) {
        return {
          ok: false,
          message: `تعذر إكمال دفع A2U الجاري أولًا، فلم يُنشأ دفع جديد: ${ongoing.message}`,
        }
      }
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
): Promise<{ ok: true } | { ok: false; message: string }> {
  const hash = txHash.trim()
  if (!hash) return { ok: false, message: 'txid مطلوب' }

  try {
    await piPaymentService.completePayment(piPaymentId, hash)
    return { ok: true }
  } catch (err) {
    const raw = err instanceof Error ? err.message : 'فشل إتمام A2U'
    return { ok: false, message: translateA2UError(raw) }
  }
}
