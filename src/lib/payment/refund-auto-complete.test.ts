import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { mapPatientRefundRow } from './refund-queue'

const read = (rel: string) => readFileSync(join(process.cwd(), rel), 'utf8')

describe('pending refunds auto-complete without owner txid', () => {
  it('claims the row atomically before either completion path', () => {
    const escrow = read('src/lib/payment/instant-consult-escrow.ts')
    const claimAnchorAt = escrow.indexOf('// Atomic claim for BOTH paths')
    const claimAt = escrow.indexOf("walletMode: 'processing'", claimAnchorAt)
    const recreateAt = escrow.indexOf('if (!piPaymentId) {', claimAt)
    const autoSubmitAt = escrow.indexOf('submitAndCompleteA2U(piPaymentId, {')
    expect(claimAt).toBeGreaterThan(-1)
    expect(recreateAt).toBeGreaterThan(claimAt)
    expect(autoSubmitAt).toBeGreaterThan(claimAt)
    expect(escrow).toContain('notes: row.notes')
    expect(escrow).toContain("if (claimed.count === 0)")
    // Recreation context comes from the row, not Pi DTO field names.
    expect(escrow).toContain('uid: row.user?.piUid')
    expect(escrow).toContain('supersededPiPaymentId: piPaymentId')
  })

  it('persists explicit failure reason and stays pending on auto failure', () => {
    const escrow = read('src/lib/payment/instant-consult-escrow.ts')
    expect(escrow).toContain('cancelledSuperseded: auto.cancelledSuperseded')
    expect(escrow).toContain('failureReason,')
    expect(escrow).toContain('retryable: true,')
    // Cancelled-payments limit: cooldown persisted, gate before claim.
    expect(escrow).toContain('isTooManyCancelledPayments(previousFailure)')
    expect(escrow).toContain('nextRetryAt: nextRetryAt.toISOString()')
    const gateAt = escrow.indexOf('storedRetryAt.getTime() > Date.now()')
    const claimAt = escrow.indexOf(
      "walletMode: 'processing'",
      escrow.indexOf('// Atomic claim for BOTH paths'),
    )
    expect(gateAt).toBeGreaterThan(-1)
    expect(gateAt).toBeLessThan(claimAt)
    // A recreated-but-unsubmitted payment keeps its piPaymentId on the
    // row so the next attempt submits it instead of paying a second one.
    expect(escrow).toContain('return failPending(payout.message)')
  })

  it('never completes a cancelled payment; supersedes and cools down', () => {
    const payout = read('src/lib/pi/a2u-payout.ts')
    // Manual path checks Pi state before completePayment and refuses.
    const manualAt = payout.indexOf('export async function completeA2UPayout')
    const checkAt = payout.indexOf('isCancelledUnsubmitted(dto)', manualAt)
    const completeAt = payout.indexOf('piPaymentService.completePayment', manualAt)
    expect(checkAt).toBeGreaterThan(manualAt)
    expect(checkAt).toBeLessThan(completeAt)
    expect(payout).toContain('cancelledSuperseded: true')
    // No immediate recreation after cancelling: superseded stop only.
    expect(payout).not.toContain('recreated = await sendA2UPayout')
    const escrow = read('src/lib/payment/instant-consult-escrow.ts')
    // Superseded row clears the active id and schedules the cooldown;
    // a manual txid cannot bypass it without an active payment.
    expect(escrow).toContain('piPaymentId: null, supersededPiPaymentId: piPaymentId')
    expect(escrow).toContain('if (!txHash.trim() || !piPaymentId)')
    expect(escrow).toContain('cancelledSuperseded: done.cancelledSuperseded')
    expect(escrow).toContain('supersedesPaymentId: meta.supersededPiPaymentId')
    expect(escrow).toContain('isCancelledPaymentError(previousFailure)')
  })

  it('sweep refuses to run without the app-wallet seed', () => {
    const escrow = read('src/lib/payment/instant-consult-escrow.ts')
    expect(escrow).toContain('export async function autoCompletePendingPatientRefunds')
    expect(escrow).toContain('if (!isAutoA2UConfigured())')
    expect(escrow).toContain('AUTO_A2U_NOT_CONFIGURED_MSG')
  })

  it('API exposes autoConfigured and auto actions; UI auto-runs once', () => {
    const route = read('src/app/api/admin/patient-refunds/route.ts')
    expect(route).toContain('autoConfigured: isAutoA2UConfigured()')
    expect(route).toContain('PatientRefundCompleteSchema.safeParse(body)')
    const request = read('src/lib/payment/patient-refund-request.ts')
    expect(request).toContain("z.enum(['auto', 'auto-all', 'complete'])")
    const panel = read('src/components/admin/PatientRefundsPanel.tsx')
    expect(panel).toContain("action: 'auto-all'")
    expect(panel).toContain('autoAttemptedRef.current = true')
    expect(panel).toContain("action: 'auto', transactionId")
    expect(panel).toContain("t('autoCompleteBtn')")
  })

  it('queue rows carry the persisted failure reason', () => {
    const row = mapPatientRefundRow({
      id: 'tx-9',
      amountTotal: 10,
      status: 'PENDING',
      txHash: null,
      notes: JSON.stringify({
        purpose: 'APPOINTMENT_REFUND', walletRefund: 10, piPaymentId: 'pi-9',
        walletMode: 'pending', failureReason: 'insufficient balance',
      }),
      createdAt: new Date('2026-12-25T09:26:00Z'),
      user: { piUsername: 'patient9', email: null },
    })
    expect(row.failureReason).toBe('insufficient balance')
    expect(row.walletMode).toBe('pending')
  })
})
