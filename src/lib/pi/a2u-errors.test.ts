import { describe, expect, it } from 'vitest'
import {
  A2U_ONGOING_MSG,
  A2U_SEED_FORMAT_MSG,
  A2U_SEED_MISMATCH_MSG,
  extractLinkedTxid,
  parseA2URecreateFields,
  parseOngoingPaymentId,
  translateA2UError,
} from './a2u-errors'

describe('parseOngoingPaymentId', () => {
  it('extracts the ongoing payment identifier from a Pi create error body', () => {
    const message =
      'Pi A2U create failed: 400 {"error":"ongoing_payment_found","error_message":"ongoing","payment":{"identifier":"pay-ongoing-1","amount":10}}'
    expect(parseOngoingPaymentId(message)).toBe('pay-ongoing-1')
  })

  it('extracts payment_id variants and ignores unrelated errors', () => {
    expect(
      parseOngoingPaymentId('{"error":"ongoing_payment_found","payment_id":"pay-2"}'),
    ).toBe('pay-2')
    expect(parseOngoingPaymentId('some other failure')).toBeNull()
    expect(parseOngoingPaymentId('{"error":"ongoing_payment_found"}')).toBeNull()
  })
})

describe('extractLinkedTxid', () => {
  it('extracts txid from pi-backend already-submitted error', () => {
    const message = JSON.stringify({
      message: 'This payment already has a linked txid',
      paymentId: 'pay-1',
      txid: 'tx-abc',
    })
    expect(extractLinkedTxid(message)).toBe('tx-abc')
    expect(extractLinkedTxid('unrelated')).toBeNull()
  })
})

describe('parseA2URecreateFields', () => {
  it('reads Pi Platform API user._uid (the field that was missing)', () => {
    expect(
      parseA2URecreateFields({ amount: 10, user: { _uid: 'pi-user-1' } }),
    ).toEqual({ ok: true, uid: 'pi-user-1', amount: 10 })
  })

  it('reads top-level user_uid and user.uid fallbacks, string amount', () => {
    expect(parseA2URecreateFields({ amount: '10.0000', user_uid: 'pi-user-2' })).toEqual({
      ok: true,
      uid: 'pi-user-2',
      amount: 10,
    })
    expect(parseA2URecreateFields({ amount: 5, user: { uid: 'pi-user-3' } })).toEqual({
      ok: true,
      uid: 'pi-user-3',
      amount: 5,
    })
  })

  it('prefers refund-row context over DTO shape', () => {
    expect(
      parseA2URecreateFields(
        { amount: 10, user: { _uid: 'dto-user' } },
        { uid: 'row-user', amount: 10 },
      ),
    ).toEqual({ ok: true, uid: 'row-user', amount: 10 })
    expect(parseA2URecreateFields(null, { uid: 'row-user', amount: '10' })).toEqual({
      ok: true,
      uid: 'row-user',
      amount: 10,
    })
  })

  it('names the exact missing field', () => {
    expect(parseA2URecreateFields({ amount: 10, user: {} })).toEqual({
      ok: false,
      missing: 'uid',
    })
    expect(parseA2URecreateFields({ user: { _uid: 'pi-user-1' } })).toEqual({
      ok: false,
      missing: 'amount',
    })
    expect(parseA2URecreateFields({ amount: 0, user: { _uid: 'pi-user-1' } })).toEqual({
      ok: false,
      missing: 'amount',
    })
  })
})

describe('translateA2UError', () => {
  it('names the wrong app-wallet seed explicitly in Arabic', () => {
    expect(translateA2UError('You should use a private seed of your app wallet!')).toBe(
      A2U_SEED_MISMATCH_MSG,
    )
    expect(A2U_SEED_MISMATCH_MSG).toContain('PI_WALLET_PRIVATE_SEED')
    expect(A2U_SEED_MISMATCH_MSG).toContain('لا ترسل السر في المحادثة')
  })

  it('names seed format and ongoing payment explicitly', () => {
    expect(translateA2UError("Wallet private seed must starts with 'S'")).toBe(
      A2U_SEED_FORMAT_MSG,
    )
    expect(translateA2UError('400 {"error":"ongoing_payment_found"}')).toBe(A2U_ONGOING_MSG)
  })

  it('passes unknown errors through unchanged', () => {
    expect(translateA2UError('horizon timeout')).toBe('horizon timeout')
  })
})
