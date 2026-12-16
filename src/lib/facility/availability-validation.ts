import { DayOfWeek } from '@prisma/client'

export interface FacilitySlotInput {
  day: DayOfWeek
  startTime: string
  endTime: string
  slotMinutes: number
  isActive: boolean
}

function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number)
  return h * 60 + m
}

export function validateFacilityAvailabilitySlots(slots: FacilitySlotInput[]): string | null {
  const seenDays = new Set<DayOfWeek>()
  for (const slot of slots) {
    if (seenDays.has(slot.day)) {
      return `يوم مكرر في الجدول: ${slot.day}`
    }
    seenDays.add(slot.day)
    if (slot.isActive && toMinutes(slot.endTime) <= toMinutes(slot.startTime)) {
      return `وقت النهاية يجب أن يكون بعد وقت البداية ليوم ${slot.day}`
    }
    if (slot.slotMinutes < 10 || slot.slotMinutes > 180) {
      return 'مدة الموعد يجب أن تكون بين 10 و 180 دقيقة'
    }
  }
  return null
}
