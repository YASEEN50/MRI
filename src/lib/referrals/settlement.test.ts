import { describe, expect, it } from 'vitest'
import { maxSettlementAmount, validateSettlementAmount } from './settlement-amount'

describe('paid referral settlement amount', () => {
  it('caps at the referring doctor share (95% after platform fee)', () => {
    expect(maxSettlementAmount(100)).toBe(95)
    expect(maxSettlementAmount(10)).toBe(9.5)
    expect(maxSettlementAmount(0)).toBe(0)
  })

  it('accepts an agreed amount within the cap', () => {
    expect(validateSettlementAmount(40, 100)).toBeNull()
    expect(validateSettlementAmount(95, 100)).toBeNull()
  })

  it('rejects missing, zero and over-cap amounts', () => {
    expect(validateSettlementAmount(undefined, 100)).not.toBeNull()
    expect(validateSettlementAmount(0, 100)).not.toBeNull()
    expect(validateSettlementAmount(95.0001, 100)).not.toBeNull()
    expect(validateSettlementAmount(10, undefined)).not.toBeNull()
  })
})
