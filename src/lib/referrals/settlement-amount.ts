// Pure settlement-amount rules (no database), shared by the API and tests.

function round4(n: number): number {
  return Math.round(n * 10000) / 10000
}

/** Cap: the referring doctor's share of the original payment (95% after
 * the 5% platform fee), floored to 4 decimals so it never exceeds it. */
export function maxSettlementAmount(coveredFeeAmount: number): number {
  if (!Number.isFinite(coveredFeeAmount) || coveredFeeAmount <= 0) return 0
  return Math.floor(coveredFeeAmount * 0.95 * 10000) / 10000
}

export function validateSettlementAmount(
  amount: number | undefined,
  coveredFeeAmount: number | undefined,
): string | null {
  if (amount === undefined || !Number.isFinite(amount) || amount <= 0) {
    return 'الإحالة المدفوعة إلى طبيب تتطلب مبلغ تسوية متفقاً عليه أكبر من صفر'
  }
  if (round4(amount) !== amount) {
    return 'مبلغ التسوية بأربع خانات عشرية كحد أقصى'
  }
  const cap = maxSettlementAmount(coveredFeeAmount ?? 0)
  if (cap <= 0) {
    return 'لا يمكن تحديد حصة الطبيب المحيل من الدفع الأصلي لهذه الإحالة'
  }
  if (amount > cap) {
    return `مبلغ التسوية يتجاوز حصة الطبيب المحيل من الدفع الأصلي (الحد الأقصى ${cap} π)`
  }
  return null
}

