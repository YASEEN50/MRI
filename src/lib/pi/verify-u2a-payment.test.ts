import { describe, expect, it, vi } from 'vitest'
vi.mock('@/lib/prisma', () => ({
  prisma: { user: { findFirst: vi.fn(async () => ({ piUid: 'uid-1' })) } },
}))
import { assertPiAmount, assertPiMetadata, assertPiPaymentOwner, assertPiTxid } from './verify-u2a-payment'
import type { PiPaymentDto } from './pi-payment-dto'
const payment: PiPaymentDto = {
  identifier: 'p1', user_uid: 'uid-1', amount: 0.001, memo: '',
  metadata: { purpose: 'PREMIO', planType: 'MONTHLY' },
  status: { developer_approved: false, developer_completed: false, cancelled: false, user_cancelled: false },
  transaction: { txid: 'tx-1', verified: true },
}
describe('U2A payment verification', () => {
  it('rejects a payment smaller than the price', () => {
    expect(() => assertPiAmount(payment, 100)).toThrow()
  })
  it('rejects metadata that differs from the request', () => {
    expect(() => assertPiMetadata(payment, { purpose: 'PREMIO', planType: 'LIFETIME' })).toThrow()
  })
  it('rejects another Pi user', async () => {
    await expect(assertPiPaymentOwner({ ...payment, user_uid: 'uid-2' }, 'u')).rejects.toThrow()
    await expect(assertPiPaymentOwner(payment, 'u')).resolves.toBeUndefined()
  })
  it('rejects a mismatched txid', () => {
    expect(() => assertPiTxid(payment, 'tx-2')).toThrow()
  })
})
