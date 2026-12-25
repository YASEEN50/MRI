import PiNetwork from 'pi-backend'
import {
  getPiNetworkApiKey,
  isPiPaymentsConfigured,
} from '@/lib/pi/pi-api-key'
import { piPaymentService } from '@/infrastructure/pi-network/pi-payment.service'
import { isValidPiWalletSeed, resolveA2UCompletionMode } from '@/lib/pi/a2u-mode'
import {
  extractLinkedTxid,
  parseA2URecreateFields,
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
  | { ok: false; message: string }
> {
  if (!isAutoA2UConfigured()) return { ok: false, message: AUTO_A2U_NOT_CONFIGURED_MSG }

  // Wallet-alignment repair, checked against Pi's own record immediately
  // before acting: an unsubmitted payment from a previously connected
  // wallet is cancelled (no transaction exists, so nothing was paid),
  // then recreated once from the connected wallet whose seed is in
  // Vercel. The recreation carries supersedesPaymentId so a retry that
  // finds it still ongoing completes THAT payment instead of creating
  // (and paying) another one. Callers completing an ongoing payment on
  // behalf of a different payout pass recreateIfCancelledMismatch:false
  // so only the cancelled payment's own refund row recreates it.
  const dto = await fetchPayment(piPaymentId)
  if (isUnsubmittedFromOtherWallet(dto) || isCancelledUnsubmitted(dto)) {
    if (dto && !isCancelledUnsubmitted(dto)) {
      try {
        const pi = getPiClient() as unknown as PiClientWithPaymentOps
        await pi.cancelPayment(piPaymentId)
      } catch (err) {
        const raw = err instanceof Error ? err.message : 'فشل إلغاء دفع A2U غير المرسل'
        return { ok: false, message: translateA2UError(raw) }
      }
    }
    if (options?.recreateIfCancelledMismatch === false) {
      return {
        ok: false,
        message:
          'أُلغي دفع A2U الجاري غير المرسل لأنه أُنشئ من محفظة تطبيق سابقة لا تطابق بذرتها الموضوعة؛ لم يتحرك مبلغ، وسيُعاد إنشاء الاسترداد من المحفظة المتصلة الحالية عند معالجة صفه.',
      }
    }
    const fields = parseA2URecreateFields(dto, options?.recreate)
    if (!fields.ok) {
      return {
        ok: false,
        message:
          fields.missing === 'uid'
            ? 'أُلغي دفع A2U غير المرسل من محفظة سابقة، لكن معرّف Pi للمستلم (uid) ناقص في سجل الدفع وصف الاسترداد؛ بقي الاسترداد معلّقًا ظاهرًا ولم يتحرك مبلغ.'
            : 'أُلغي دفع A2U غير المرسل من محفظة سابقة، لكن مبلغ إعادة الإنشاء (amount) ناقص أو غير صالح في سجل الدفع وصف الاسترداد؛ بقي الاسترداد معلّقًا ظاهرًا ولم يتحرك مبلغ.',
      }
    }
    const recreated = await sendA2UPayout({
      uid: fields.uid,
      amount: fields.amount,
      memo: dto?.memo || 'MRI — استرداد',
      metadata: {
        ...(dto?.metadata ?? {}),
        supersedesPaymentId: piPaymentId,
      },
    })
    if (recreated.ok && recreated.mode === 'completed') {
      return { ok: true, txHash: recreated.txHash, piPaymentId: recreated.piPaymentId }
    }
    return {
      ok: false,
      message: recreated.ok
        ? recreated.message
        : `أُلغي الدفع غير المرسل من المحفظة السابقة وتعذرت إعادة إنشائه الآن، وبقي الاسترداد معلّقًا: ${recreated.message}`,
    }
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
      // If the ongoing payment is this payout's own recreation (same
      // supersedesPaymentId), completing it IS this payout: never create
      // another one after it, or the refund would be paid twice.
      const ongoingDto = await fetchPayment(ongoingId)
      const supersedes = input.metadata?.supersedesPaymentId
      const ongoingSupersedes = ongoingDto?.metadata?.supersedesPaymentId
      const ongoing = await submitAndCompleteA2U(ongoingId, {
        recreateIfCancelledMismatch: false,
      })
      if (!ongoing.ok) {
        // A cancelled unsubmitted mismatch was cleared without moving
        // money; creating this payout now is safe and intended.
        if (!ongoing.message.includes('أُلغي دفع A2U الجاري')) {
          return {
            ok: false,
            message: `تعذر إكمال دفع A2U الجاري أولًا، فلم يُنشأ دفع جديد: ${ongoing.message}`,
          }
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
