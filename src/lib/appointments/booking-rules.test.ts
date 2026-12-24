import { describe, it, expect } from 'vitest'
import {
  SLOT_TAKEN_CODE,
  SlotTakenError,
  bookingLockKeys,
  isRetryableBookingError,
  isSlotTakenError,
  withBookingRetry,
} from '@/lib/appointments/booking-rules'

describe('booking lock keys', () => {
  it('locks doctor before facility in a fixed order', () => {
    expect(bookingLockKeys({ doctorId: 'd1', facilityId: 'f1' })).toEqual([
      'mri:booking:doctor:d1',
      'mri:booking:facility:f1',
    ])
    expect(bookingLockKeys({ facilityId: 'f1' })).toEqual(['mri:booking:facility:f1'])
    expect(bookingLockKeys({ doctorId: 'd1' })).toEqual(['mri:booking:doctor:d1'])
    expect(bookingLockKeys({})).toEqual([])
    expect(bookingLockKeys({ doctorId: null, facilityId: undefined })).toEqual([])
  })

  it('same doctor always maps to the same key (racers serialize)', () => {
    expect(bookingLockKeys({ doctorId: 'd1' })).toEqual(bookingLockKeys({ doctorId: 'd1' }))
    expect(bookingLockKeys({ doctorId: 'd1' })).not.toEqual(bookingLockKeys({ doctorId: 'd2' }))
  })
})

describe('retryable booking errors', () => {
  it('recognizes Prisma P2034 and Postgres serialization/deadlock', () => {
    expect(isRetryableBookingError({ code: 'P2034' })).toBe(true)
    expect(isRetryableBookingError({ code: '40001' })).toBe(true)
    expect(isRetryableBookingError({ code: '40P01' })).toBe(true)
    expect(
      isRetryableBookingError(new Error('could not serialize access due to concurrent update')),
    ).toBe(true)
    expect(isRetryableBookingError(new Error('deadlock detected'))).toBe(true)
  })

  it('does not retry slot-taken or unrelated errors', () => {
    expect(isRetryableBookingError(new SlotTakenError())).toBe(false)
    expect(isRetryableBookingError(new Error('boom'))).toBe(false)
    expect(isRetryableBookingError(null)).toBe(false)
    expect(isRetryableBookingError('P2034')).toBe(false)
  })
})

describe('slot taken error', () => {
  it('carries the SLOT_TAKEN code for client-side translation', () => {
    const err = new SlotTakenError()
    expect(err.code).toBe(SLOT_TAKEN_CODE)
    expect(isSlotTakenError(err)).toBe(true)
    expect(isSlotTakenError({ code: SLOT_TAKEN_CODE })).toBe(true)
    expect(isSlotTakenError(new Error('x'))).toBe(false)
  })
})

describe('withBookingRetry', () => {
  it('retries a serialization failure and then succeeds', async () => {
    let calls = 0
    const result = await withBookingRetry(async () => {
      calls++
      if (calls === 1) throw Object.assign(new Error('write conflict'), { code: 'P2034' })
      return 'booked'
    })
    expect(result).toBe('booked')
    expect(calls).toBe(2)
  })

  it('second racer sees SLOT_TAKEN on retry and is not retried further', async () => {
    let calls = 0
    await expect(
      withBookingRetry(async () => {
        calls++
        if (calls === 1) throw Object.assign(new Error('write conflict'), { code: 'P2034' })
        throw new SlotTakenError()
      }),
    ).rejects.toBeInstanceOf(SlotTakenError)
    expect(calls).toBe(2)
  })

  it('gives up after max attempts', async () => {
    let calls = 0
    await expect(
      withBookingRetry(async () => {
        calls++
        throw Object.assign(new Error('write conflict'), { code: 'P2034' })
      }, 3),
    ).rejects.toMatchObject({ code: 'P2034' })
    expect(calls).toBe(3)
  })
})
