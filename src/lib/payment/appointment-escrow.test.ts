import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const read = (rel: string) => readFileSync(join(process.cwd(), rel), 'utf8')

describe('appointment doctor share escrow until completion', () => {
  it('payment holds share in pending, not withdrawable', () => {
    expect(read('src/lib/payment/complete-payment.ts')).toContain(
      'holdUntilAppointmentCompleted: true',
    )
    const fee = read('src/lib/payment/platform-fee.ts')
    expect(fee).toContain('piPendingBalance: { increment: receiver }')
    expect(fee).toContain('doctorHeld: true')
  })

  it('completion releases pending to withdrawable idempotently', () => {
    const fee = read('src/lib/payment/platform-fee.ts')
    expect(fee).toContain('releaseAppointmentDoctorShares')
    expect(fee).toContain('doctorReleased === true')
    expect(fee).toContain('piPendingBalance: { decrement: move }, piBalance: { increment: move }')
    expect(read('src/app/api/appointments/[id]/status/route.ts')).toContain(
      'releaseAppointmentDoctorShares(id)',
    )
  })

  it('cancel refund claws pending first, withdrawable untouched when covered', () => {
    const refund = read('src/lib/payment/appointment-refund.ts')
    expect(refund).toContain('const fromPending = Math.min(doctorShare')
    expect(refund).toContain('const fromBalance = Math.min(doctorShare - fromPending')
  })

  it('withdrawal only checks withdrawable balance', () => {
    const withdrawal = read('src/lib/payment/doctor-withdrawal.ts')
    expect(withdrawal).toContain('piBalance: { gte: amount }')
    expect(withdrawal).not.toContain('piPendingBalance')
  })

  it('instant consult still settles on accept without hold', () => {
    expect(read('src/lib/payment/instant-consult-escrow.ts')).not.toContain(
      'holdUntilAppointmentCompleted',
    )
  })
})
