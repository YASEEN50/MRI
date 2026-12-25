import { describe, expect, it } from 'vitest'
import { classifyAppointmentRefund } from './appointment-refund-mode'

describe('appointment refund mode', () => {
  it('never calls a pending A2U a completed wallet refund', () => {
    expect(classifyAppointmentRefund({ walletMode: 'pending', walletRefund: 10 })).toBe('wallet_pending')
  })
  it('distinguishes wallet completion from internal credit', () => {
    expect(classifyAppointmentRefund({ walletMode: 'completed', walletRefund: 10 })).toBe('wallet_completed')
    expect(classifyAppointmentRefund({ walletMode: 'skipped', creditRefund: 10 })).toBe('internal_credit')
  })
  it('does not invent a refund when nothing moved', () => {
    expect(classifyAppointmentRefund({ walletMode: 'skipped' })).toBe('failed')
  })
})
