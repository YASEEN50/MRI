import { describe, expect, it } from 'vitest'
import {
  DEFAULT_PI_VALIDATION_KEY,
  getPiValidationKey,
  getPiValidationKeyForHost,
} from './validation-key'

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

describe('getPiValidationKeyForHost', () => {
  const env = { PI_VALIDATION_KEY: 'mainnet-key' }

  it('serves the Testnet key on the Testnet alias domain', () => {
    expect(getPiValidationKeyForHost('mri-testnet.vercel.app', env)).toBe(
      DEFAULT_PI_VALIDATION_KEY,
    )
    expect(
      getPiValidationKeyForHost('MRI-TESTNET.vercel.app:443', env),
    ).toBe(DEFAULT_PI_VALIDATION_KEY)
  })

  it('serves the Mainnet env key on the main domain and other hosts', () => {
    expect(getPiValidationKeyForHost('mri-yaseen2.vercel.app', env)).toBe(
      'mainnet-key',
    )
    expect(getPiValidationKeyForHost(null, env)).toBe('mainnet-key')
    expect(getPiValidationKeyForHost(undefined, env)).toBe('mainnet-key')
  })

  it('falls back to the Testnet key on other hosts when env is unset', () => {
    expect(getPiValidationKeyForHost('mri-yaseen2.vercel.app', {})).toBe(
      DEFAULT_PI_VALIDATION_KEY,
    )
  })
})
