import { describe, expect, it } from 'vitest'
import { isValidPiWalletSeed, resolveA2UCompletionMode } from './a2u-mode'

// S-prefixed 56-character seed shape (dummy value, not a real wallet).
const VALID_SEED = `S${'A'.repeat(55)}`

describe('resolveA2UCompletionMode', () => {
  it('simulates only when no Pi API key is configured (local dev)', () => {
    expect(
      resolveA2UCompletionMode({ paymentsConfigured: false, walletSeed: undefined }),
    ).toBe('simulate')
    expect(
      resolveA2UCompletionMode({ paymentsConfigured: false, walletSeed: VALID_SEED }),
    ).toBe('simulate')
  })

  it('auto-completes on testnet/mainnet when the app-wallet seed is set', () => {
    expect(
      resolveA2UCompletionMode({ paymentsConfigured: true, walletSeed: VALID_SEED }),
    ).toBe('auto')
  })

  it('stays pending, never fake-completed, when the seed is missing', () => {
    expect(
      resolveA2UCompletionMode({ paymentsConfigured: true, walletSeed: undefined }),
    ).toBe('pending')
  })

  it('stays pending when the seed format is wrong', () => {
    expect(
      resolveA2UCompletionMode({ paymentsConfigured: true, walletSeed: 'passphrase words' }),
    ).toBe('pending')
    expect(
      resolveA2UCompletionMode({ paymentsConfigured: true, walletSeed: 'Sshort' }),
    ).toBe('pending')
  })
})

describe('isValidPiWalletSeed', () => {
  it('accepts only S-prefixed 56-character seeds', () => {
    expect(isValidPiWalletSeed(VALID_SEED)).toBe(true)
    expect(isValidPiWalletSeed(undefined)).toBe(false)
    expect(isValidPiWalletSeed('')).toBe(false)
    expect(isValidPiWalletSeed(`G${'A'.repeat(55)}`)).toBe(false)
  })
})
