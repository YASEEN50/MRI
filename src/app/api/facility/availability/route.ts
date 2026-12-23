import { NextRequest } from 'next/server'
import { DayOfWeek } from '@prisma/client'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { ok, fromAppError, serverError, fail } from '@/lib/api-response'
import { requireFacilityProfile } from '@/lib/facility/require-facility-profile'
import { validateFacilityAvailabilitySlots } from '@/lib/facility/availability-validation'
import { newlyOpenedSlots } from '@/lib/follows/rules'
import { notifyFollowersOfNewAvailability } from '@/lib/follows/service'

const SlotSchema = z.object({
  day: z.nativeEnum(DayOfWeek),
  startTime: z.string().regex(/^\d{2}:\d{2}$/),
  endTime: z.string().regex(/^\d{2}:\d{2}$/),
  slotMinutes: z.number().min(10).max(180).default(30),
  isActive: z.boolean().default(true),
})

const Schema = z.array(SlotSchema)

export async function GET() {
  try {
    const auth = await requireFacilityProfile()
    if (!auth.success) return fromAppError(auth.error)

    const slots = await prisma.availability.findMany({
      where: { facilityId: auth.facilityId },
      orderBy: { dayOfWeek: 'asc' },
    })

    return ok(
      slots.map((s) => ({
        id: s.id,
        day: s.dayOfWeek,
        startTime: s.startTime,
        endTime: s.endTime,
        slotMinutes: s.slotMinutes,
        isActive: s.isActive,
      })),
    )
  } catch (err) {
    console.error('[GET /api/facility/availability]', err)
    return serverError()
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await requireFacilityProfile()
    if (!auth.success) return fromAppError(auth.error)

    const body = await req.json()
    const parsed = Schema.safeParse(body)
    if (!parsed.success) {
      return fail('بيانات غير صحيحة', { code: 'BAD_REQUEST', status: 400 })
    }

    const validationError = validateFacilityAvailabilitySlots(parsed.data)
    if (validationError) {
      return fail(validationError, { code: 'BAD_REQUEST', status: 400 })
    }

    const previousSlots = await prisma.availability.findMany({
      where: { facilityId: auth.facilityId },
      select: { dayOfWeek: true, startTime: true, endTime: true, isActive: true },
    })

    await prisma.$transaction([
      prisma.availability.deleteMany({ where: { facilityId: auth.facilityId } }),
      prisma.availability.createMany({
        data: parsed.data.map((s) => ({
          facilityId: auth.facilityId,
          dayOfWeek: s.day,
          startTime: s.startTime,
          endTime: s.endTime,
          slotMinutes: s.slotMinutes,
          isActive: s.isActive,
        })),
      }),
    ])

    const opened = newlyOpenedSlots(
      previousSlots,
      parsed.data.map((s) => ({
        dayOfWeek: s.day, startTime: s.startTime, endTime: s.endTime, isActive: s.isActive,
      })),
    )
    if (opened.length > 0) {
      await notifyFollowersOfNewAvailability({
        targetType: 'FACILITY', targetId: auth.facilityId, openedSlots: opened,
      }).catch((err) => console.error('[followers] availability notify failed:', err))
    }

    return ok({ message: 'تم حفظ أوقات عمل المنشأة بنجاح' })
  } catch (err) {
    console.error('[POST /api/facility/availability]', err)
    return serverError()
  }
}
