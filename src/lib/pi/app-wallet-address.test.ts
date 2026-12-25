import { describe, expect, it } from 'vitest'
import { deriveAppWalletAddress } from './app-wallet-address'

// Public Stellar documentation test vector (not a real wallet).
const TEST_SEED = 'SBK2VIYYSVG76E7VC3QHYARNFLY2EAQXDHRC7BMXBBGIFG74ARPRMNQM'
const TEST_ADDRESS = 'GDHMW6QZOL73SHKG2JA3YHXFDHM46SS5ZRWEYF5BCYHX2C5TVO6KZBYL'

describe('deriveAppWalletAddress', () => {
  it('derives the public G-address from a valid seed', () => {
    const address = deriveAppWalletAddress(TEST_SEED)
    expect(address).toBe(TEST_ADDRESS)
    expect(address).toHaveLength(56)
    expect(address?.startsWith('G')).toBe(true)
  })

  it('never returns any part of the seed', () => {
    const address = deriveAppWalletAddress(TEST_SEED)
    expect(address).not.toContain(TEST_SEED)
    expect(address).not.toContain(TEST_SEED.slice(1, 20))
  })

  it('returns null for a missing seed', () => {
    expect(deriveAppWalletAddress(undefined)).toBeNull()
    expect(deriveAppWalletAddress('')).toBeNull()
  })

  it('returns null for malformed or checksum-bad seeds', () => {
    expect(deriveAppWalletAddress('passphrase words')).toBeNull()
    expect(deriveAppWalletAddress(`S${'A'.repeat(55)}`)).toBeNull()
    expect(deriveAppWalletAddress(TEST_ADDRESS)).toBeNull()
    const flipped = `${TEST_SEED.slice(0, 55)}${TEST_SEED.endsWith('M') ? 'N' : 'M'}`
    expect(deriveAppWalletAddress(flipped)).toBeNull()
  })
})
