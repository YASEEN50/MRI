import { describe, expect, it } from 'vitest'
import {
  decideA2UTestClaim,
  isA2UTestEnabled,
  isAllowedA2UTestHost,
  isMissingWalletScopeError,
} from './a2u-test'

describe('isA2UTestEnabled', () => {
  it('is closed by default', () => {
    expect(isA2UTestEnabled({})).toBe(false)
    expect(isA2UTestEnabled({ PI_ENABLE_A2U_TEST: 'false' })).toBe(false)
    expect(isA2UTestEnabled({ PI_ENABLE_A2U_TEST: '1' })).toBe(false)
  })

  it('opens only on exact true', () => {
    expect(isA2UTestEnabled({ PI_ENABLE_A2U_TEST: 'true' })).toBe(true)
  })
})

describe('isAllowedA2UTestHost', () => {
  it('allows only the Testnet hosts', () => {
    expect(isAllowedA2UTestHost('mri-testnet.vercel.app')).toBe(true)
    expect(isAllowedA2UTestHost('mri7661.pinet.com')).toBe(true)
    expect(isAllowedA2UTestHost('MRI7661.PINET.COM:443')).toBe(true)
  })

  it('rejects the Mainnet host and anything else', () => {
    expect(isAllowedA2UTestHost('mri-yaseen2.vercel.app')).toBe(false)
    expect(isAllowedA2UTestHost('mri4634.pinet.com')).toBe(false)
    expect(isAllowedA2UTestHost('evil.example.com')).toBe(false)
    expect(isAllowedA2UTestHost(null)).toBe(false)
    expect(isAllowedA2UTestHost(undefined)).toBe(false)
  })
})

describe('decideA2UTestClaim', () => {
  it('allows a first attempt while slots remain', () => {
    expect(decideA2UTestClaim(null, 0)).toEqual({ action: 'allow' })
    expect(decideA2UTestClaim(null, 4)).toEqual({ action: 'allow' })
  })

  it('blocks a repeat uid after success or while in progress', () => {
    expect(decideA2UTestClaim('SUCCEEDED', 1)).toEqual({
      action: 'already-succeeded',
    })
    expect(decideA2UTestClaim('PENDING', 1)).toEqual({ action: 'in-progress' })
  })

  it('allows retry after failure only while a slot is free', () => {
    expect(decideA2UTestClaim('FAILED', 4)).toEqual({ action: 'allow' })
    expect(decideA2UTestClaim('FAILED', 5)).toEqual({ action: 'limit-reached' })
  })

  it('enforces the five-payment cap', () => {
    expect(decideA2UTestClaim(null, 5)).toEqual({ action: 'limit-reached' })
    expect(decideA2UTestClaim(null, 6)).toEqual({ action: 'limit-reached' })
  })
})

describe('isMissingWalletScopeError', () => {
  it('recognises Pi missing_scope refusals', () => {
    expect(isMissingWalletScopeError(new Error('401 missing_scope'))).toBe(true)
    expect(isMissingWalletScopeError('wallet_address scope required')).toBe(true)
  })

  it('does not match unrelated failures', () => {
    expect(isMissingWalletScopeError(new Error('network timeout'))).toBe(false)
    expect(isMissingWalletScopeError(null)).toBe(false)
  })
})
