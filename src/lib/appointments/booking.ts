import { Prisma, AppointmentStatus } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import {
  BookingSlotError,
  SLOT_TAKEN_CODE,
  SlotTakenError,
  bookingLockKeys,
  withBookingRetry,
} from '@/lib/appointments/booking-rules'
import {
  type AvailabilityWindow,
  type BookableSlot,
  generateSlotsForWindow,
  parseDateOnly,
  rangesOverlap,
  slotFitsAvailability,
  slotToDate,
  dayOfWeekFromDate,
} from '@/lib/appointments/slots'

interface ExistingAppointment {
  scheduledAt: Date
  duration: number
}

type TxClient = Prisma.TransactionClient

export async function hasAppointmentConflict(params: {
  doctorId?: string
  facilityId?: string
  scheduledAt: Date
  duration: number
  excludeId?: string
  tx?: TxClient
}): Promise<boolean> {
  const { doctorId, facilityId, scheduledAt, duration, excludeId, tx } = params
  if (!doctorId && !facilityId) return false

  const db = tx ?? prisma
  // Scope: the doctor's own appointments; plus facility-only appointments
  // when a facility is involved (a surgery with doctor+facility must not
  // collide with a facility-only booking, and vice versa). Other doctors'
  // appointments at the same facility do not block this doctor.
  const scope =
    doctorId && facilityId
      ? { OR: [{ doctorId }, { facilityId, doctorId: null }] }
      : doctorId
        ? { doctorId }
        : { facilityId }
  const candidates = await db.appointment.findMany({
    where: {
      deletedAt: null,
      status: { not: AppointmentStatus.CANCELLED },
      ...(excludeId ? { id: { not: excludeId } } : {}),
      ...scope,
    },
    select: { scheduledAt: true, duration: true },
  })

  return candidates.some(appt =>
    rangesOverlap(scheduledAt, duration, appt.scheduledAt, appt.duration),
  )
}

export async function loadExistingAppointmentsForDate(
  date: string,
  params: { doctorId?: string; facilityId?: string },
): Promise<ExistingAppointment[]> {
  const dayStart = slotToDate(date, '00:00')
  const dayEnd = new Date(slotToDate(date, '23:59').getTime() + 60_000)

  return prisma.appointment.findMany({
    where: {
      deletedAt: null,
      status: { not: AppointmentStatus.CANCELLED },
      scheduledAt: { gte: dayStart, lt: dayEnd },
      ...(params.doctorId ? { doctorId: params.doctorId } : { facilityId: params.facilityId }),
    },
    select: { scheduledAt: true, duration: true },
  })
}

function filterBookableSlots(
  candidates: BookableSlot[],
  existing: ExistingAppointment[],
  now: Date,
): BookableSlot[] {
  return candidates.filter(slot => {
    const start = new Date(slot.scheduledAt)
    if (start <= now) return false
    return !existing.some(appt =>
      rangesOverlap(start, slot.duration, appt.scheduledAt, appt.duration),
    )
  })
}

export async function getAvailableSlots(params: {
  date: string
  doctorId?: string
  facilityId?: string
}): Promise<BookableSlot[]> {
  const { date, doctorId, facilityId } = params
  if (!parseDateOnly(date)) return []
  if (!doctorId && !facilityId) return []

  const dow = dayOfWeekFromDate(date)

  const windows: AvailabilityWindow[] = await prisma.availability.findMany({
    where: {
      isActive: true,
      dayOfWeek: dow,
      ...(doctorId ? { doctorId } : { facilityId }),
    },
    select: {
      dayOfWeek: true,
      startTime: true,
      endTime: true,
      slotMinutes: true,
      isActive: true,
    },
  })

  if (!windows.length) return []

  const existing = await loadExistingAppointmentsForDate(date, { doctorId, facilityId })
  const now = new Date()

  const candidates = windows.flatMap(w => generateSlotsForWindow(date, w))
  candidates.sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt))

  const unique = new Map<string, BookableSlot>()
  for (const slot of candidates) unique.set(slot.scheduledAt, slot)

  return filterBookableSlots([...unique.values()], existing, now)
}

async function assertBookableSlotInTx(
  tx: TxClient,
  params: {
    scheduledAt: Date
    duration: number
    doctorId?: string
    facilityId?: string
  },
): Promise<{ ok: true } | { ok: false; message: string; code?: string }> {
  const { scheduledAt, duration, doctorId, facilityId } = params

  if (scheduledAt <= new Date()) {
    return { ok: false, message: 'يجب أن يكون موعد الحجز في المستقبل' }
  }

  const windows: AvailabilityWindow[] = await tx.availability.findMany({
    where: {
      isActive: true,
      ...(doctorId ? { doctorId } : { facilityId }),
    },
    select: {
      dayOfWeek: true,
      startTime: true,
      endTime: true,
      slotMinutes: true,
      isActive: true,
    },
  })

  if (!windows.length) {
    return { ok: false, message: 'لا توجد أوقات عمل متاحة للحجز' }
  }

  if (!slotFitsAvailability(scheduledAt, duration, windows)) {
    return { ok: false, message: 'الوقت المختار خارج أوقات العمل المتاحة' }
  }

  if (await hasAppointmentConflict({ doctorId, facilityId, scheduledAt, duration, tx })) {
    return {
      ok: false,
      message: 'هذا الوقت محجوز بالفعل، يرجى اختيار وقت آخر',
      code: SLOT_TAKEN_CODE,
    }
  }

  return { ok: true }
}

export async function assertBookableSlot(params: {
  scheduledAt: Date
  duration: number
  doctorId?: string
  facilityId?: string
}): Promise<{ ok: true } | { ok: false; message: string; code?: string }> {
  return assertBookableSlotInTx(prisma, params)
}

/**
 * Serialize bookings per provider with a transaction-scoped advisory lock.
 * The first racer proceeds; the second waits for commit, then its conflict
 * check reads committed data (ReadCommitted) and rejects with SLOT_TAKEN.
 * 64-bit md5-derived key avoids 32-bit hashtext collisions between doctors.
 */
async function lockBookingProviders(
  tx: TxClient,
  params: { doctorId?: string | null; facilityId?: string | null },
): Promise<void> {
  for (const key of bookingLockKeys(params)) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(('x' || substr(md5(${key}), 1, 16))::bit(64)::bigint)`
  }
}

function throwSlotCheckFailure(slotCheck: { message: string; code?: string }): never {
  if (slotCheck.code === SLOT_TAKEN_CODE) throw new SlotTakenError(slotCheck.message)
  throw new BookingSlotError(slotCheck.message)
}

export async function createBookedAppointment(
  data: Prisma.AppointmentUncheckedCreateInput,
  slotParams: {
    scheduledAt: Date
    duration: number
    doctorId?: string
    facilityId?: string
  },
) {
  return withBookingRetry(() =>
    prisma.$transaction(
      async tx => {
        await lockBookingProviders(tx, slotParams)
        const slotCheck = await assertBookableSlotInTx(tx, slotParams)
        if (!slotCheck.ok) throwSlotCheckFailure(slotCheck)
        return tx.appointment.create({ data })
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    ),
  )
}

/**
 * Guarded create without the availability-window check, for doctor/facility
 * scheduled surgery: same advisory lock + in-transaction conflict re-check,
 * so a surgery can never race a patient booking into the same slot.
 */
export async function createAppointmentWithConflictGuard(
  data: Prisma.AppointmentUncheckedCreateInput,
  slotParams: {
    scheduledAt: Date
    duration: number
    doctorId?: string
    facilityId?: string
  },
  conflictMessage = 'يوجد تعارض في الجدول الزمني لهذا الوقت، يرجى اختيار موعد آخر',
) {
  return withBookingRetry(() =>
    prisma.$transaction(
      async tx => {
        await lockBookingProviders(tx, slotParams)
        const conflict = await hasAppointmentConflict({ ...slotParams, tx })
        if (conflict) throw new SlotTakenError(conflictMessage)
        return tx.appointment.create({ data })
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    ),
  )
}
