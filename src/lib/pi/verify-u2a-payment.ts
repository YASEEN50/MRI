// Server-side verification of User-to-App payments: never trust the browser's copy.
import { prisma } from '@/lib/prisma'
import { getPiNetworkApiKey } from '@/lib/pi/pi-api-key'
import { parsePiPaymentDto, type PiPaymentDto } from '@/lib/pi/pi-payment-dto'

export class PiPaymentVerificationError extends Error {}

export async function fetchPiPayment(paymentId: string): Promise<PiPaymentDto> {
  const apiKey = getPiNetworkApiKey()
  if (!apiKey) throw new PiPaymentVerificationError('مدفوعات Pi غير مهيأة')
  const res = await fetch(`https://api.minepi.com/v2/payments/${encodeURIComponent(paymentId)}`, {
    headers: { Authorization: `Key ${apiKey}` },
    cache: 'no-store',
  })
  if (!res.ok) throw new PiPaymentVerificationError('تعذر التحقق من الدفعة لدى Pi')
  const raw = (await res.json()) as Record<string, unknown>
  const payment = parsePiPaymentDto(raw)
  if (!payment || payment.identifier !== paymentId || raw.direction !== 'user_to_app') {
    throw new PiPaymentVerificationError('بيانات الدفعة من Pi غير صالحة')
  }
  return payment
}

export async function assertPiPaymentOwner(payment: PiPaymentDto, userId: string): Promise<void> {
  if (payment.status.cancelled || payment.status.user_cancelled) {
    throw new PiPaymentVerificationError('الدفعة ملغاة')
  }
  const user = await prisma.user.findFirst({
    where: { id: userId, deletedAt: null },
    select: { piUid: true },
  })
  if (!user?.piUid || user.piUid !== payment.user_uid) {
    throw new PiPaymentVerificationError('الدفعة لا تخص حساب Pi المرتبط بهذا المستخدم')
  }
}

export function assertPiAmount(payment: PiPaymentDto, expected: number): void {
  if (!Number.isFinite(expected) || Math.abs(payment.amount - expected) > 0.0001) {
    throw new PiPaymentVerificationError('مبلغ الدفعة لا يطابق المبلغ المطلوب')
  }
}

export function assertPiMetadata(payment: PiPaymentDto, expected: Record<string, string | undefined>): void {
  for (const [key, value] of Object.entries(expected)) {
    if (value !== undefined && payment.metadata[key] !== value) {
      throw new PiPaymentVerificationError('بيانات الدفعة لا تطابق الطلب')
    }
  }
}

export function assertPiTxid(payment: PiPaymentDto, txid: string): void {
  if (payment.transaction?.txid && payment.transaction.txid !== txid) {
    throw new PiPaymentVerificationError('معرف المعاملة لا يطابق دفعة Pi')
  }
}
