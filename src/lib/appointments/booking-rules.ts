// Pure rules for atomic appointment booking (double-booking prevention).
//
// Two patients racing for the same doctor + time: the first transaction to
// take the provider advisory lock wins; the second waits, then re-checks
// conflicts against committed data and is rejected with SLOT_TAKEN before any
// Pi payment is attempted (payment only starts after creation succeeds).

export const SLOT_TAKEN_CODE = 'SLOT_TAKEN'
export const SLOT_UNAVAILABLE_CODE = 'SLOT_UNAVAILABLE'

export const SLOT_TAKEN_MESSAGE = 'هذا الوقت محجوز بالفعل، يرجى اختيار وقت آخر'

export class BookingSlotError extends Error {
  readonly code: string

  constructor(message: string, code: string = SLOT_UNAVAILABLE_CODE) {
    super(message)
    this.name = 'BookingSlotError'
    this.code = code
  }
}

export class SlotTakenError extends BookingSlotError {
  constructor(message: string = SLOT_TAKEN_MESSAGE) {
    super(message, SLOT_TAKEN_CODE)
    this.name = 'SlotTakenError'
  }
}

export function isSlotTakenError(err: unknown): err is SlotTakenError {
  return (
    err instanceof SlotTakenError ||
    (typeof err === 'object' &&
      err !== null &&
      (err as { code?: unknown }).code === SLOT_TAKEN_CODE)
  )
}

/**
 * Advisory-lock keys for a booking, in a fixed order (doctor before
 * facility) so concurrent transactions can never deadlock on lock order.
 * Both keys are locked when both are present: a surgery with doctor+facility
 * must serialize against a facility-only booking and a doctor-only booking.
 */
export function bookingLockKeys(params: {
  doctorId?: string | null
  facilityId?: string | null
}): string[] {
  const keys: string[] = []
  if (params.doctorId) keys.push(`mri:booking:doctor:${params.doctorId}`)
  if (params.facilityId) keys.push(`mri:booking:facility:${params.facilityId}`)
  return keys
}

/**
 * Prisma P2034 / Postgres 40001 (serialization failure) and 40P01
 * (deadlock detected) are safe to retry: the whole transaction rolled back,
 * so nothing was created or charged.
 */
export function isRetryableBookingError(err: unknown): boolean {
  if (typeof err !== 'object' || err === null) return false
  const code = (err as { code?: unknown }).code
  if (code === 'P2034' || code === '40001' || code === '40P01') return true
  const message = (err as { message?: unknown }).message
  return (
    typeof message === 'string' &&
    (message.includes('40001') ||
      message.includes('40P01') ||
      /could not serialize access/i.test(message) ||
      /deadlock detected/i.test(message))
  )
}

export const MAX_BOOKING_ATTEMPTS = 3

export async function withBookingRetry<T>(
  run: () => Promise<T>,
  maxAttempts: number = MAX_BOOKING_ATTEMPTS,
): Promise<T> {
  let lastError: unknown
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await run()
    } catch (err) {
      lastError = err
      if (!isRetryableBookingError(err) || attempt === maxAttempts) throw err
      // Small jittered backoff so the winner can commit before we re-check.
      await new Promise(resolve => setTimeout(resolve, 40 * attempt + Math.random() * 40))
    }
  }
  throw lastError
}
