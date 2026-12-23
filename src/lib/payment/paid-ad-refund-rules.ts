/**
 * Pure decision rules for paid-ad rejection refunds (owner decision
 * 2026-12-23: a rejected ad returns its money in full to its owner).
 * Kept dependency-free so the rules are unit-testable without Prisma.
 */

export type AdStatusLike =
  | 'PENDING_PAYMENT'
  | 'PENDING_REVIEW'
  | 'ACTIVE'
  | 'PAUSED'
  | 'EXPIRED'
  | 'REJECTED'

export type AdRefundStatusLike = 'NONE' | 'PENDING' | 'COMPLETED' | 'FAILED'

/** Only ads still in the review queue can be rejected from review. */
export function canRejectFromReview(status: AdStatusLike): boolean {
  return status === 'PENDING_REVIEW' || status === 'PENDING_PAYMENT'
}

/** Amount owed back: the full paid price, never a fee-deducted part. */
export function refundableAmount(
  paidAt: Date | string | null,
  pricePi: number | null,
  requesterUserId: string | null,
): number {
  if (!paidAt || pricePi == null || !requesterUserId) return 0
  const amount = Math.round(pricePi * 10000) / 10000
  return amount > 0.0001 ? amount : 0
}

/**
 * What a reject/retry call should do for an already-rejected ad:
 * retry a failed refund, refund a legacy rejection that predates the
 * rule, or report the existing state without refunding again.
 */
export function rejectedAdAction(
  refundStatus: AdRefundStatusLike,
  amount: number,
): 'retry' | 'already' {
  if (amount <= 0) return 'already'
  return refundStatus === 'FAILED' || refundStatus === 'NONE' ? 'retry' : 'already'
}
