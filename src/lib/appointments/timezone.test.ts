import { describe, expect, it } from 'vitest'
import {
  compareAppointmentTimezones,
  formatDiffHoursLabel,
  formatOffsetLabel,
  getCountryTimezone,
  getTimezoneOffsetMinutes,
} from '@/lib/appointments/timezone'

describe('cross-border timezone helpers', () => {
  it('maps country codes to IANA timezones case-insensitively', () => {
    expect(getCountryTimezone('sa')).toBe('Asia/Riyadh')
    expect(getCountryTimezone('EG')).toBe('Africa/Cairo')
    expect(getCountryTimezone('TR')).toBe('Europe/Istanbul')
    expect(getCountryTimezone('XX')).toBeNull()
    expect(getCountryTimezone(null)).toBeNull()
  })

  it('computes UTC offset minutes and readable labels', () => {
    const sample = new Date('2026-01-15T12:00:00.000Z')
    expect(getTimezoneOffsetMinutes(sample, 'Asia/Riyadh')).toBe(180)
    expect(getTimezoneOffsetMinutes(sample, 'Europe/Berlin')).toBe(60)
    expect(getTimezoneOffsetMinutes(sample, 'Asia/Kolkata')).toBe(330)
    expect(formatOffsetLabel(180)).toBe('GMT+3')
    expect(formatOffsetLabel(330)).toBe('GMT+5:30')
    expect(formatOffsetLabel(-300)).toBe('GMT-5')
  })

  it('formats offset differences clearly', () => {
    expect(formatDiffHoursLabel(0)).toBeNull()
    expect(formatDiffHoursLabel(120)).toBe('+2h')
    expect(formatDiffHoursLabel(-90)).toBe('-1h 30m')
  })

  it('compares viewer timezone against hospital country timezone', () => {
    const result = compareAppointmentTimezones({
      scheduledAt: '2026-01-15T12:00:00.000Z',
      locale: 'en-GB',
      targetCountry: 'SA',
      viewerZone: 'Europe/Berlin',
    })
    expect(result).not.toBeNull()
    expect(result?.viewerOffset).toBe('GMT+1')
    expect(result?.targetOffset).toBe('GMT+3')
    expect(result?.isDifferentOffset).toBe(true)
    expect(result?.diffLabel).toBe('+2h')
    expect(result?.viewerTime).toBe('13:00')
    expect(result?.targetTime).toBe('15:00')
  })
})
