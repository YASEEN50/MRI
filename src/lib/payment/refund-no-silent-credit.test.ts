import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const read = (rel: string) => readFileSync(join(process.cwd(), rel), 'utf8')

describe('wallet refunds never vanish into internal credit', () => {
  it('appointment and instant refunds keep failed A2U pending and retryable', () => {
    const appointment = read('src/lib/payment/appointment-refund.ts')
    const instant = read('src/lib/payment/instant-consult-escrow.ts')
    for (const src of [appointment, instant]) {
      expect(src).toContain("failureReason: payout.message, retryable: true")
      expect(src).toContain("failureReason: 'MISSING_PI_UID', retryable: true")
      expect(src).not.toContain('creditRefund = walletRefund')
      expect(src).not.toContain('creditRefund: split.creditRefund + split.walletRefund')
    }
  })

  it('paid-ad refund stays pending instead of credit fallback', () => {
    const ad = read('src/lib/payment/paid-ad-refund.ts')
    expect(ad).toContain('pendingRetryable(payout.message)')
    expect(ad).toContain("pendingRetryable('MISSING_PI_UID')")
    expect(ad).not.toContain('piCreditBalance: { increment: amount }')
    expect(ad).not.toContain('piBalance: { increment: amount }')
  })

  it('pending queue can retry a claim with no Pi payment id', () => {
    const escrow = read('src/lib/payment/instant-consult-escrow.ts')
    expect(escrow).toContain('Retryable pending claim whose A2U creation failed')
    expect(escrow).not.toContain("if (!piPaymentId) return { ok: false, message: 'معرف دفع Pi غير موجود' }")
  })

  it('cancellation checks payment transactions, not only isPaid flags', () => {
    const status = read('src/app/api/appointments/[id]/status/route.ts')
    expect(status).toContain('refund = await refundAppointmentPayments')
    expect(status).not.toContain('if (appointment.isPaid || appointment.isDepositPaid)')
  })
})
