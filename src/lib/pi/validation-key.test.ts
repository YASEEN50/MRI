import { describe, expect, it } from 'vitest'
import { DEFAULT_PI_VALIDATION_KEY, getPiValidationKey } from './validation-key'

describe('getPiValidationKey', () => {
  it('falls back to the current Testnet key when the env var is unset', () => {
    expect(getPiValidationKey({})).toBe(DEFAULT_PI_VALIDATION_KEY)
    expect(getPiValidationKey({ PI_VALIDATION_KEY: '   ' })).toBe(
      DEFAULT_PI_VALIDATION_KEY,
    )
  })

  it('uses the deployment key when PI_VALIDATION_KEY is set', () => {
    expect(getPiValidationKey({ PI_VALIDATION_KEY: 'mainnet-key' })).toBe(
      'mainnet-key',
    )
    expect(getPiValidationKey({ PI_VALIDATION_KEY: '  padded-key  ' })).toBe(
      'padded-key',
    )
  })
})
