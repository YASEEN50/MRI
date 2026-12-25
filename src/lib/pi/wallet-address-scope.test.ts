import { describe, expect, it } from 'vitest'
import { PI_AUTH_SCOPES } from './pi-scopes'
import { parsePiMeResponse, parsePiWalletAddress } from './verify-access-token'

const VALID_ADDRESS = `G${'A'.repeat(55)}`

describe('wallet_address scope (A2U missing_scope fix)', () => {
  it('requests wallet_address on every Pi authenticate', () => {
    expect(PI_AUTH_SCOPES).toContain('wallet_address')
    expect(PI_AUTH_SCOPES).toContain('username')
    expect(PI_AUTH_SCOPES).toContain('payments')
  })

  it('parses wallet_address from verified /v2/me payload', () => {
    expect(
      parsePiMeResponse({
        uid: 'u1',
        username: 'yaseen',
        wallet_address: VALID_ADDRESS,
      }),
    ).toEqual({ uid: 'u1', username: 'yaseen', walletAddress: VALID_ADDRESS })
  })

  it('parses nested credentials wallet_address', () => {
    expect(
      parsePiMeResponse({
        uid: 'u1',
        username: 'yaseen',
        credentials: { wallet_address: VALID_ADDRESS },
      })?.walletAddress,
    ).toBe(VALID_ADDRESS)
  })

  it('omits wallet address when scope was not granted', () => {
    expect(parsePiMeResponse({ uid: 'u1', username: 'yaseen' })).toEqual({
      uid: 'u1',
      username: 'yaseen',
    })
  })

  it('rejects malformed wallet addresses', () => {
    expect(parsePiWalletAddress('not-an-address')).toBeUndefined()
    expect(parsePiWalletAddress(`S${'A'.repeat(55)}`)).toBeUndefined()
    expect(parsePiWalletAddress(123)).toBeUndefined()
    expect(
      parsePiMeResponse({ uid: 'u1', username: 'y', wallet_address: 'x' }),
    ).toEqual({ uid: 'u1', username: 'y' })
  })

  it('rejects payloads without uid/username', () => {
    expect(parsePiMeResponse(null)).toBeNull()
    expect(parsePiMeResponse({ username: 'y' })).toBeNull()
  })
})
