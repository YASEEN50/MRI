import { beforeEach, describe, expect, it, vi } from 'vitest'

type Row = Record<string, any>
const db = vi.hoisted(() => ({ row: {} as Record<string, any>, balance: 0 }))

vi.mock('@/lib/pi/a2u-payout', () => ({ isAutoA2UConfigured: () => true }))
vi.mock('@/lib/payment/auto-withdrawal-gateway', () => ({ piPayoutGateway: {} }))
vi.mock('@/lib/prisma', () => {
  const apply = (data: Row) => {
    for (const [k, v] of Object.entries(data)) {
      db.row[k] = v && typeof v === 'object' && 'increment' in v ? db.row[k] + (v as any).increment : v
    }
  }
  const prisma: Row = {
    withdrawalRequest: {
      updateMany: async ({ where, data }: Row) => {
        if (where.status && !where.status.in.includes(db.row.status)) return { count: 0 }
        if (where.AND && db.row.lockedUntil && db.row.lockedUntil > new Date()) return { count: 0 }
        if (where.AND && db.row.nextRetryAt && db.row.nextRetryAt > new Date()) return { count: 0 }
        apply(data)
        return { count: 1 }
      },
      update: async ({ data }: Row) => apply(data),
      findUniqueOrThrow: async () => ({ ...db.row }),
    },
    doctorProfile: { update: async ({ data }: Row) => { db.balance += data.piBalance.increment } },
    transaction: { update: async () => {} },
    notification: { create: async () => {} },
  }
  prisma.$transaction = async (fn: (tx: Row) => unknown) => fn(prisma)
  return { prisma }
})

import { processAutoWithdrawal } from './auto-withdrawal'

function fakeGateway(over: Row = {}) {
  return {
    findOpen: vi.fn(async () => null),
    create: vi.fn(async () => 'pay-1'),
    get: vi.fn(async () => ({
      identifier: 'pay-1', direction: 'app_to_user', user_uid: 'uid-1', amount: 5,
      metadata: { withdrawalId: 'w1' }, from_address: 'A', to_address: 'B', status: {},
    })),
    sign: vi.fn(async () => ({ xdr: 'xdr', hash: 'hash' })),
    chainStatus: vi.fn(async () => 'success'),
    submit: vi.fn(async () => {}),
    complete: vi.fn(async () => {}),
    findSentTx: vi.fn(async () => null),
    ...over,
  } as any
}

const later = () => { db.row.nextRetryAt = null }

beforeEach(() => {
  db.balance = 0
  db.row = {
    id: 'w1', doctorId: 'd', userId: 'u', amount: 5, piUid: 'uid-1', status: 'PENDING',
    piPaymentId: null, signedXdr: null, signedTxHash: null, lockedUntil: null,
    nextRetryAt: null, attempts: 0, transactionId: 't',
  }
})

describe('automatic withdrawal', () => {
  it('pays, stores the txid, and does nothing on a repeat', async () => {
    const g = fakeGateway()
    expect(await processAutoWithdrawal('w1', g)).toBe('completed')
    expect(db.row.txHash).toBe('hash')
    expect(await processAutoWithdrawal('w1', g)).toBe('skipped')
    expect(g.submit).toHaveBeenCalledTimes(1)
  })

  it('does not send again after a crash between sending and recording', async () => {
    const g = fakeGateway({ complete: vi.fn().mockRejectedValueOnce(new Error('down')).mockResolvedValue(undefined) })
    expect(await processAutoWithdrawal('w1', g)).toBe('pending')
    later()
    expect(await processAutoWithdrawal('w1', g)).toBe('completed')
    expect(g.sign).toHaveBeenCalledTimes(1)
    expect(g.submit).toHaveBeenCalledTimes(1)
  })

  it('re-sends the same signed transaction when the outcome is unknown', async () => {
    const g = fakeGateway({
      submit: vi.fn().mockRejectedValueOnce(new Error('timeout')).mockResolvedValue(undefined),
      chainStatus: vi.fn(async () => 'unknown'),
    })
    expect(await processAutoWithdrawal('w1', g)).toBe('pending')
    expect(db.balance).toBe(0)
    later()
    expect(await processAutoWithdrawal('w1', g)).toBe('completed')
    expect(g.sign).toHaveBeenCalledTimes(1)
  })

  it('refunds exactly once on a permanent failure', async () => {
    const g = fakeGateway({ create: vi.fn().mockRejectedValue(new Error('missing_scope')) })
    expect(await processAutoWithdrawal('w1', g)).toBe('refunded')
    expect(await processAutoWithdrawal('w1', g)).toBe('skipped')
    expect(db.balance).toBe(5)
  })

  it('waits on the Pi cooldown without refunding', async () => {
    const g = fakeGateway({ create: vi.fn().mockRejectedValue(new Error('too_many_cancelled_payments')) })
    expect(await processAutoWithdrawal('w1', g)).toBe('pending')
    expect(await processAutoWithdrawal('w1', g)).toBe('skipped')
    expect(db.balance).toBe(0)
  })

  it('adopts a withdrawal started by hand and completes it without a manual txid', async () => {
    db.row.status = 'PROCESSING'
    db.row.piPaymentId = 'pay-1'
    const g = fakeGateway()
    expect(await processAutoWithdrawal('w1', g)).toBe('completed')
    expect(g.create).not.toHaveBeenCalled()
    expect(g.submit).toHaveBeenCalledTimes(1)
    expect(db.row.txHash).toBe('hash')
  })

  it('does not pay twice when the manual transfer already landed', async () => {
    db.row.status = 'PROCESSING'
    db.row.piPaymentId = 'pay-1'
    const g = fakeGateway({ findSentTx: vi.fn(async () => 'manual-hash') })
    expect(await processAutoWithdrawal('w1', g)).toBe('completed')
    expect(g.sign).not.toHaveBeenCalled()
    expect(g.submit).not.toHaveBeenCalled()
    expect(g.complete).toHaveBeenCalledWith('pay-1', 'manual-hash')
    expect(db.row.txHash).toBe('manual-hash')
  })
})
