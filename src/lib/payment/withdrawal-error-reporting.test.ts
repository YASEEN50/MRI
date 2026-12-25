import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { formatWithdrawalPiError } from '@/lib/payment/doctor-withdrawal'

const read = (rel: string) => readFileSync(join(process.cwd(), rel), 'utf8')

describe('doctor withdrawal Pi error reporting', () => {
  it('translates ongoing_payment_found with the blocking payment id', () => {
    const raw =
      'Pi A2U create failed: 400 {"error":"ongoing_payment_found","payment":{"identifier":"pay_123abc"}}'
    const msg = formatWithdrawalPiError(raw, 'start')
    expect(msg).toContain('pay_123abc')
    expect(msg).toContain('A2U')
  })

  it('translates too_many_cancelled_payments clearly', () => {
    const raw = 'Pi A2U create failed: 400 {"error":"too_many_cancelled_payments"}'
    const msg = formatWithdrawalPiError(raw, 'start')
    expect(msg).toContain('too_many_cancelled_payments')
    expect(msg).toContain('قيد الانتظار')
  })

  it('translates cancelled_payment clearly', () => {
    const raw = 'Pi complete failed: 400 {"error":"cancelled_payment"}'
    const msg = formatWithdrawalPiError(raw, 'complete')
    expect(msg).toContain('cancelled_payment')
  })

  it('translates missing wallet_address scope clearly', () => {
    const raw = 'Pi A2U create failed: 403 {"error":"missing_scope","scope":"wallet_address"}'
    const msg = formatWithdrawalPiError(raw, 'start')
    expect(msg).toContain('wallet_address')
  })

  it('surfaces generic Pi JSON error code without returning raw stack traces', () => {
    const raw = 'Pi A2U create failed: 400 {"error":"invalid_amount","error_message":"Amount too small"}'
    const msg = formatWithdrawalPiError(raw, 'start')
    expect(msg).toContain('invalid_amount')
    expect(msg).toContain('Amount too small')
  })

  it('returns explicit messages in processWithdrawalByAdmin instead of rethrowing HTTP 500', () => {
    const withdrawal = read('src/lib/payment/doctor-withdrawal.ts')
    expect(withdrawal).toContain("return { ok: false, message: formatWithdrawalPiError(raw, 'start') }")
    expect(withdrawal).toContain("return { ok: false, message: formatWithdrawalPiError(raw, 'complete') }")
    expect(read('src/components/admin/WithdrawalsPanel.tsx')).toContain('res.json().catch(() => null)')
  })
})
