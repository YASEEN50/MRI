import { describe, expect, it } from 'vitest'
import {
  canRejectFromReview,
  refundableAmount,
  rejectedAdAction,
} from './paid-ad-refund-rules'

describe('paid ad rejection refund rules', () => {
  it('only review-queue ads can be rejected from review', () => {
    expect(canRejectFromReview('PENDING_REVIEW')).toBe(true)
    expect(canRejectFromReview('PENDING_PAYMENT')).toBe(true)
    expect(canRejectFromReview('ACTIVE')).toBe(false)
    expect(canRejectFromReview('PAUSED')).toBe(false)
    expect(canRejectFromReview('REJECTED')).toBe(false)
  })

  it('refunds the full paid amount with no fee deducted', () => {
    expect(refundableAmount(new Date(), 25, 'user-1')).toBe(25)
    expect(refundableAmount(new Date(), 10.123456, 'user-1')).toBe(10.1235)
  })

  it('owes nothing for unpaid or ownerless ads', () => {
    expect(refundableAmount(null, 25, 'user-1')).toBe(0)
    expect(refundableAmount(new Date(), null, 'user-1')).toBe(0)
    expect(refundableAmount(new Date(), 25, null)).toBe(0)
    expect(refundableAmount(new Date(), 0, 'user-1')).toBe(0)
  })

  it('retries failed and legacy refunds, never repeats a finished one', () => {
    expect(rejectedAdAction('FAILED', 25)).toBe('retry')
    expect(rejectedAdAction('NONE', 25)).toBe('retry')
    expect(rejectedAdAction('COMPLETED', 25)).toBe('already')
    expect(rejectedAdAction('PENDING', 25)).toBe('already')
    expect(rejectedAdAction('FAILED', 0)).toBe('already')
  })
})
