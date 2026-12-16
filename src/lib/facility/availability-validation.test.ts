import { describe, expect, it } from 'vitest'
import { DayOfWeek } from '@prisma/client'
import { validateFacilityAvailabilitySlots } from '@/lib/facility/availability-validation'

describe('validateFacilityAvailabilitySlots', () => {
  it('accepts valid non-overlapping weekly schedule', () => {
    const err = validateFacilityAvailabilitySlots([
      {
        day: DayOfWeek.SUNDAY,
        startTime: '08:00',
        endTime: '18:00',
        slotMinutes: 30,
        isActive: true,
      },
      {
        day: DayOfWeek.MONDAY,
        startTime: '09:00',
        endTime: '17:00',
        slotMinutes: 20,
        isActive: true,
      },
    ])
    expect(err).toBeNull()
  })

  it('rejects duplicate days or endTime <= startTime', () => {
    expect(
      validateFacilityAvailabilitySlots([
        {
          day: DayOfWeek.SUNDAY,
          startTime: '18:00',
          endTime: '08:00',
          slotMinutes: 30,
          isActive: true,
        },
      ]),
    ).not.toBeNull()

    expect(
      validateFacilityAvailabilitySlots([
        {
          day: DayOfWeek.MONDAY,
          startTime: '08:00',
          endTime: '12:00',
          slotMinutes: 30,
          isActive: true,
        },
        {
          day: DayOfWeek.MONDAY,
          startTime: '13:00',
          endTime: '17:00',
          slotMinutes: 30,
          isActive: true,
        },
      ]),
    ).not.toBeNull()
  })
})
