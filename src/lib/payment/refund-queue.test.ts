import { describe, expect, it } from 'vitest'
import { mapPatientRefundRow } from './refund-queue'

describe('pending refund queue rows', () => {
  it('maps a stuck paid-ad refund with purpose and ad id', () => {
    const row = mapPatientRefundRow({
      id: 'tx-1',
      amountTotal: 10,
      status: 'PENDING',
      txHash: null,
      notes: JSON.stringify({
        purpose: 'PAID_AD_REFUND', adId: 'ad-1', piPaymentId: 'pi-1',
        toAddress: 'GABC', piUsername: 'doctor1', walletMode: 'pending',
      }),
      createdAt: new Date('2026-12-23T17:00:00Z'),
      user: { piUsername: 'doctor1', email: null },
    })
    expect(row.purpose).toBe('PAID_AD_REFUND')
    expect(row.adId).toBe('ad-1')
    expect(row.amount).toBe(10)
    expect(row.piPaymentId).toBe('pi-1')
    expect(row.toAddress).toBe('GABC')
  })

  it('maps an appointment refund wallet portion', () => {
    const row = mapPatientRefundRow({
      id: 'tx-2',
      amountTotal: 5,
      status: 'PENDING',
      txHash: null,
      appointmentId: 'apt-1',
      notes: JSON.stringify({
        purpose: 'APPOINTMENT_REFUND', appointmentId: 'apt-1',
        walletRefund: 5, creditRefund: 0, piPaymentId: 'pi-2', toAddress: 'GDEF',
      }),
      createdAt: new Date('2026-12-23T17:00:00Z'),
      user: { piUsername: 'patient1', email: null },
    })
    expect(row.purpose).toBe('APPOINTMENT_REFUND')
    expect(row.appointmentId).toBe('apt-1')
    expect(row.amount).toBe(5)
  })
})
