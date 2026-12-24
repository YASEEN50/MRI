import { describe, expect, it } from 'vitest'
import {
  canManagePrescription,
  prescriptionHref,
  prescriptionReturnHref,
  scheduleAppointmentHref,
} from './prescription-paths'

describe('prescription paths', () => {
  it('builds a stable appointment-specific route with its origin', () => {
    expect(prescriptionHref('apt-1', 'dashboard')).toBe(
      '/dashboard/doctor/prescription/apt-1?from=dashboard',
    )
    expect(prescriptionHref('apt-1', 'case')).toBe(
      '/dashboard/doctor/prescription/apt-1?from=case',
    )
  })

  it('returns to the exact origin point', () => {
    expect(prescriptionReturnHref('apt-1', 'dashboard')).toBe('/dashboard/doctor')
    expect(prescriptionReturnHref('apt-1', 'case')).toBe('/dashboard/case/apt-1')
    expect(prescriptionReturnHref('apt-1', 'schedule')).toBe(
      '/dashboard/doctor/schedule?appointmentId=apt-1',
    )
  })

  it('falls back to the anchored schedule for unknown origins', () => {
    expect(prescriptionReturnHref('apt-1', 'https://example.com')).toBe(
      scheduleAppointmentHref('apt-1'),
    )
    expect(prescriptionReturnHref('apt-1', null)).toBe(scheduleAppointmentHref('apt-1'))
  })

  it('only allows prescription management for confirmed/completed visits', () => {
    expect(canManagePrescription('CONFIRMED')).toBe(true)
    expect(canManagePrescription('COMPLETED')).toBe(true)
    expect(canManagePrescription('PENDING')).toBe(false)
    expect(canManagePrescription('CANCELLED')).toBe(false)
  })
})
