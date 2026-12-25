/**
 * Pure helpers for Pi A2U error handling: identifying an ongoing payment
 * that must complete before a new one can be created, reconciling an
 * already-submitted payment, and translating raw Pi/pi-backend errors
 * into explicit Arabic reasons the owner can act on.
 */

export const A2U_SEED_MISMATCH_MSG =
  'السر الموضوع في Vercel باسم PI_WALLET_PRIVATE_SEED ليس سر محفظة التطبيق المتصلة في Pi Developer Portal، لذلك رفضت Pi التوقيع. استبدله بسر محفظة تطبيق التست نت المتصلة بالتطبيق نفسه (يبدأ بـS وطوله 56 حرفًا، لا عبارة كلمات محفظتك الشخصية)، ثم أعد النشر وافتح صفحة الاستردادات. لا ترسل السر في المحادثة أبدًا.'

export const A2U_SEED_FORMAT_MSG =
  'صيغة سر محفظة التطبيق في Vercel غير صحيحة: المطلوب سر محفظة تطبيق التست نت المتصلة في Pi Developer Portal، يبدأ بـS وطوله 56 حرفًا، لا عبارة كلمات. صحّحه في PI_WALLET_PRIVATE_SEED ثم أعد النشر، ولا ترسله في المحادثة أبدًا.'

export const A2U_ONGOING_MSG =
  'يوجد دفع A2U جارٍ من التطبيق يجب إكماله أولًا قبل إنشاء دفع جديد؛ لم يُنشأ دفع ثانٍ ولم يتحرك مبلغ إضافي. أكمل الاسترداد الأقدم المعلّق أولًا ثم أعد المحاولة.'

export const A2U_CANCELLED_PAYMENT_MSG =
  'هذا الدفع ملغي عند Pi ولا يمكن إكماله، ولا يوجد له txid لأن لا معاملة على الشبكة. عومل الدفع الملغي مستبدَلًا (cancelled_payment) ولم يتحرك مبلغ، وسيُعاد إنشاء الاسترداد بعد تهدئة حد الدفعات الملغية عند فتح صفحة الاستردادات. لا ترسل مبلغًا يدويًا لهذا الدفع الملغي.'

export const A2U_TOO_MANY_CANCELLED_MSG =
  'رفضت Pi إنشاء دفع A2U جديد لأن التطبيق لديه دفعات ملغية كثيرة (too_many_cancelled_payments). لم يُلغَ دفع جديد ولم يتحرك مبلغ، وبقي الاسترداد معلّقًا ظاهرًا. لا تعلن وثائق Pi الرسمية مدة لرفع هذا القيد، لذلك أوقفنا إعادة المحاولة المتكررة وجدولنا محاولة آمنة لاحقة.'

/** Pi blocks new A2U creation after too many cancelled payments. */
export function isTooManyCancelledPayments(message: string): boolean {
  return message.includes('too_many_cancelled_payments')
}

/**
 * Escalating cooldown before the next creation attempt. Pi publishes no
 * duration for this limit, so these are our own safe retry intervals —
 * never presented as Pi's unblock time.
 */
export function cancelledPaymentsCooldownMinutes(attempt: number): number {
  const steps = [60, 360, 1440]
  const index = Math.min(Math.max(Math.floor(attempt) - 1, 0), steps.length - 1)
  return steps[index] ?? 1440
}

export function nextCancelledPaymentsRetryAt(now: Date, attempt: number): Date {
  return new Date(now.getTime() + cancelledPaymentsCooldownMinutes(attempt) * 60_000)
}

export function formatRetryAtRiyadh(date: Date): string {
  return new Intl.DateTimeFormat('ar-SA', {
    timeZone: 'Asia/Riyadh',
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date)
}

/** A single cancelled payment (not the too_many_cancelled_payments limit). */
export function isCancelledPaymentError(message: string): boolean {
  return /cancelled_payment(?!s)/.test(message) || message.includes('عومل الدفع الملغي مستبدَلًا')
}

export function cancelledPaymentMessage(nextRetryAt?: Date): string {
  if (!nextRetryAt) return A2U_CANCELLED_PAYMENT_MSG
  return `${A2U_CANCELLED_PAYMENT_MSG} المحاولة الآلية التالية بعد ${formatRetryAtRiyadh(nextRetryAt)} بتوقيت الرياض.`
}

export function tooManyCancelledMessage(nextRetryAt: Date): string {
  return `${A2U_TOO_MANY_CANCELLED_MSG} المحاولة الآلية التالية بعد ${formatRetryAtRiyadh(nextRetryAt)} بتوقيت الرياض عند فتح صفحة الاستردادات.`
}

function parseEmbeddedJson(message: string): Record<string, unknown> | null {
  const start = message.indexOf('{')
  if (start < 0) return null
  try {
    const parsed = JSON.parse(message.slice(start)) as unknown
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null
  } catch {
    return null
  }
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : null
}

function asNonEmptyString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

/** Ongoing A2U payment identifier from a Pi ongoing_payment_found error. */
export function parseOngoingPaymentId(message: string): string | null {
  if (!message.includes('ongoing_payment_found')) return null
  const body = parseEmbeddedJson(message)
  const payment = asRecord(body?.payment)
  const fromJson =
    asNonEmptyString(payment?.identifier) ??
    asNonEmptyString(payment?.payment_id) ??
    asNonEmptyString(body?.paymentId) ??
    asNonEmptyString(body?.payment_id) ??
    asNonEmptyString(body?.identifier)
  if (fromJson) return fromJson
  const match = message.match(/"(?:identifier|payment_id|paymentId)"\s*:\s*"([^"]+)"/)
  return match?.[1] ?? null
}

export type A2URecreateContext = {
  uid?: string | null
  amount?: number | string | null
}

export type A2URecreateFields =
  | { ok: true; uid: string; amount: number }
  | { ok: false; missing: 'uid' | 'amount' }

/**
 * Fields needed to recreate a cancelled unsubmitted A2U payment.
 * Pi's payment DTO carries the recipient id as user._uid (Platform API)
 * or top-level user_uid (SDK callback), never user.uid alone — reading
 * only user.uid made every recreation fail as "missing data" while the
 * amount was present. The refund row's own piUid/amount (context) win
 * over the DTO so recreation does not depend on DTO shape alone.
 */
export function parseA2URecreateFields(
  dto: unknown,
  context?: A2URecreateContext,
): A2URecreateFields {
  const payment = asRecord(dto)
  const user = asRecord(payment?.user)
  const uid =
    asNonEmptyString(context?.uid) ??
    asNonEmptyString(user?._uid) ??
    asNonEmptyString(payment?.user_uid) ??
    asNonEmptyString(user?.uid)
  if (!uid) return { ok: false, missing: 'uid' }
  const rawAmount = context?.amount ?? payment?.amount
  const amount =
    typeof rawAmount === 'number'
      ? rawAmount
      : typeof rawAmount === 'string'
        ? Number(rawAmount)
        : NaN
  if (!Number.isFinite(amount) || amount <= 0) return { ok: false, missing: 'amount' }
  return { ok: true, uid, amount }
}

/** txid from pi-backend's already-submitted payment error. */
export function extractLinkedTxid(message: string): string | null {
  if (!message.includes('already has a linked txid')) return null
  const body = parseEmbeddedJson(message)
  const fromJson = asNonEmptyString(body?.txid)
  if (fromJson) return fromJson
  const match = message.match(/"txid"\s*:\s*"([^"]+)"/)
  return match?.[1] ?? null
}

/** Explicit Arabic reason for raw Pi / pi-backend A2U errors. */
export function translateA2UError(message: string): string {
  if (message.includes('You should use a private seed of your app wallet')) {
    return A2U_SEED_MISMATCH_MSG
  }
  if (
    message.includes("Wallet private seed must starts with 'S'") ||
    message.includes('Wallet private seed must be 56-character long') ||
    /invalid (secret|seed)/i.test(message)
  ) {
    return A2U_SEED_FORMAT_MSG
  }
  if (isTooManyCancelledPayments(message)) return A2U_TOO_MANY_CANCELLED_MSG
  if (isCancelledPaymentError(message)) return A2U_CANCELLED_PAYMENT_MSG
  if (message.includes('ongoing_payment_found')) return A2U_ONGOING_MSG
  if (message.includes('missing_scope') && message.includes('wallet_address')) {
    return 'المستلم لم يفوّض عنوان محفظته بعد؛ يجب أن يعيد الدخول ويوافق على تفويض عنوان المحفظة، وبقي الاسترداد معلّقًا ظاهرًا.'
  }
  const body = parseEmbeddedJson(message)
  const code = asNonEmptyString(body?.error)
  if (code) {
    return `رفضت Pi العملية (${code}) وبقي الاسترداد معلّقًا ظاهرًا ولم يتحرك مبلغ.`
  }
  return message
}
