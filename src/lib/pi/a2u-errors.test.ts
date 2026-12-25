import { describe, expect, it } from 'vitest'
import {
  A2U_CANCELLED_PAYMENT_MSG,
  A2U_ONGOING_MSG,
  A2U_SEED_FORMAT_MSG,
  A2U_SEED_MISMATCH_MSG,
  A2U_TOO_MANY_CANCELLED_MSG,
  cancelledPaymentsCooldownMinutes,
  cancelledPaymentMessage,
  extractLinkedTxid,
  isCancelledPaymentError,
  isTooManyCancelledPayments,
  nextCancelledPaymentsRetryAt,
  parseA2URecreateFields,
  parseOngoingPaymentId,
  tooManyCancelledMessage,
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

  it('translates cancelled_payment to explicit Arabic, never raw JSON', () => {
    const raw =
      'Pi complete failed: 400 {"error":"cancelled_payment","error_message":"This payment has been cancelled and cannot be completed.","payment":{"amount":10,"transaction":null}}'
    expect(isCancelledPaymentError(raw)).toBe(true)
    expect(translateA2UError(raw)).toBe(A2U_CANCELLED_PAYMENT_MSG)
    expect(A2U_CANCELLED_PAYMENT_MSG).toContain('لا يوجد له txid')
    expect(A2U_CANCELLED_PAYMENT_MSG).toContain('مستبدَلًا')
    expect(A2U_CANCELLED_PAYMENT_MSG).not.toContain('{')
    expect(cancelledPaymentMessage(new Date('2026-12-25T14:26:00.000Z'))).toContain('بتوقيت الرياض')
  })

  it('does not confuse the cancelled-payments limit with one cancelled payment', () => {
    const raw = '{"error":"too_many_cancelled_payments"}'
    expect(isCancelledPaymentError(raw)).toBe(false)
    expect(translateA2UError(raw)).toBe(A2U_TOO_MANY_CANCELLED_MSG)
  })

  it('names the cancelled-payments limit without inventing a Pi duration', () => {
    const raw =
      'Pi A2U create failed: 400 {"error":"too_many_cancelled_payments","error_message":"Your app has too many cancelled payments."}'
    expect(isTooManyCancelledPayments(raw)).toBe(true)
    expect(translateA2UError(raw)).toBe(A2U_TOO_MANY_CANCELLED_MSG)
    expect(A2U_TOO_MANY_CANCELLED_MSG).toContain('لا تعلن وثائق Pi الرسمية مدة')
    expect(A2U_TOO_MANY_CANCELLED_MSG).toContain('لم يُلغَ دفع جديد')
  })
})

describe('cancelled-payments cooldown', () => {
  it('escalates our own safe retry interval and caps it', () => {
    expect(cancelledPaymentsCooldownMinutes(1)).toBe(60)
    expect(cancelledPaymentsCooldownMinutes(2)).toBe(360)
    expect(cancelledPaymentsCooldownMinutes(3)).toBe(1440)
    expect(cancelledPaymentsCooldownMinutes(9)).toBe(1440)
  })

  it('schedules the next attempt and states it in Riyadh time', () => {
    const now = new Date('2026-12-25T13:26:00.000Z')
    const next = nextCancelledPaymentsRetryAt(now, 1)
    expect(next.toISOString()).toBe('2026-12-25T14:26:00.000Z')
    expect(tooManyCancelledMessage(next)).toContain('بتوقيت الرياض')
    expect(tooManyCancelledMessage(next)).toContain('عند فتح صفحة الاستردادات')
  })
})
