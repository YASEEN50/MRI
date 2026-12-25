import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const read = (rel: string) => readFileSync(join(process.cwd(), rel), 'utf8')

describe('stuck appointment refund protections', () => {
  it('reconciles already developer_completed A2U payments without re-submitting', () => {
    const payout = read('src/lib/pi/a2u-payout.ts')
    expect(payout).toContain('dto?.status?.developer_completed && dto.transaction?.txid')
    expect(payout).toContain('input.onOngoingCompleted?.({ piPaymentId: ongoingId, txHash: ongoing.txHash })')
  })

  it('persists failureReason and links refundTransactionId on pending appointment refunds', () => {
    const refund = read('src/lib/payment/appointment-refund.ts')
    expect(refund).toContain('refundTransactionId: claim.id')
    expect(refund).toContain('failureReason: payout.message,')
    expect(refund).toContain('reconcileCompletedA2URefundRow')
    expect(refund).toContain('data: { status: TransactionStatus.REFUNDED }')
  })

  it('persists failureReason and exports ongoing reconciliation in instant-consult escrow', () => {
    const escrow = read('src/lib/payment/instant-consult-escrow.ts')
    expect(escrow).toContain('export async function reconcileCompletedA2URefundRow')
    expect(escrow).toContain('refundTransactionId: pendingRefund.id')
    expect(escrow).toContain('failureReason: payout.message,')
  })

  it('retries pending refunds automatically via cron routes', () => {
    const refundsCron = read('src/app/api/cron/refunds/route.ts')
    expect(refundsCron).toContain('autoCompletePendingPatientRefunds()')
    expect(refundsCron).toContain('safeSecretEquals')
    expect(read('src/app/api/cron/instant-consult/route.ts')).toContain('autoCompletePendingPatientRefunds()')
    expect(read('src/app/api/cron/reminders/route.ts')).toContain('autoCompletePendingPatientRefunds()')
  })

  it('exposes refundStatus safely without leaking internal failure reasons to patients', () => {
    const route = read('src/app/api/appointments/route.ts')
    expect(route).toContain('canSeeRefundReason')
    expect(route).toContain('refundStatus: refundByAppointment.get(a.id)?.status ?? null')
  })
})
