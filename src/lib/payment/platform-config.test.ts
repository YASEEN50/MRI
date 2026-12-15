import { describe, expect, it } from 'vitest'
import { clampMinWithdrawalPi, clampPlatformFeeRate, DEFAULT_MIN_DOCTOR_WITHDRAWAL_PI, DEFAULT_PLATFORM_FEE_RATE } from '@/lib/payment/platform-config'
import { splitDoctorPayment } from '@/lib/payment/platform-fee'

describe('platform-config & dynamic fee split', () => {
  it('clamps platform fee rate safely between 0% and 30%', () => {
    expect(clampPlatformFeeRate(-0.2)).toBe(0)
    expect(clampPlatformFeeRate(0.08)).toBe(0.08)
    expect(clampPlatformFeeRate(0.95)).toBe(0.3)
    expect(clampPlatformFeeRate('invalid')).toBe(DEFAULT_PLATFORM_FEE_RATE)
  })
  it('clamps min withdrawal safely between 0.1 and 1000 Pi', () => {
    expect(clampMinWithdrawalPi(0)).toBe(0.1)
    expect(clampMinWithdrawalPi(5)).toBe(5)
    expect(clampMinWithdrawalPi(5000)).toBe(1000)
    expect(clampMinWithdrawalPi(NaN)).toBe(DEFAULT_MIN_DOCTOR_WITHDRAWAL_PI)
  })
  it('splits doctor payment using default or custom rate', () => {
    expect(splitDoctorPayment(100)).toEqual({ platformFee: 5, receiverAmount: 95 })
    expect(splitDoctorPayment(100, 0.1)).toEqual({ platformFee: 10, receiverAmount: 90 })
    expect(splitDoctorPayment(100, 0)).toEqual({ platformFee: 0, receiverAmount: 100 })
  })
})
