import { describe, expect, it } from 'vitest'
import { AppointmentPurpose, AppointmentStatus, Role, TravelReadinessStatus } from '@prisma/client'
import {
  canTransitionTravelStatus,
  cleanOptionalText,
  resolveInitialTravelStatus,
} from '@/lib/appointments/surgery'

describe('surgery travel workflow helpers', () => {
  it('sets initial travel status based on appointment purpose', () => {
    expect(resolveInitialTravelStatus(AppointmentPurpose.SURGERY)).toBe(
      TravelReadinessStatus.PENDING_PREP,
    )
    expect(resolveInitialTravelStatus(AppointmentPurpose.CONSULTATION)).toBe(
      TravelReadinessStatus.NOT_REQUIRED,
    )
    expect(resolveInitialTravelStatus(AppointmentPurpose.FOLLOW_UP)).toBe(
      TravelReadinessStatus.NOT_REQUIRED,
    )
  })

  it('prevents patients from self-approving travel clearance before provider sign-off', () => {
    expect(
      canTransitionTravelStatus({
        purpose: AppointmentPurpose.SURGERY,
        appointmentStatus: AppointmentStatus.CONFIRMED,
        current: TravelReadinessStatus.PENDING_PREP,
        next: TravelReadinessStatus.READY_TO_TRAVEL,
        role: Role.CLIENT,
      }),
    ).toBe(false)

    expect(
      canTransitionTravelStatus({
        purpose: AppointmentPurpose.SURGERY,
        appointmentStatus: AppointmentStatus.CONFIRMED,
        current: TravelReadinessStatus.PENDING_PREP,
        next: TravelReadinessStatus.CONFIRMED_TRAVEL,
        role: Role.CLIENT,
      }),
    ).toBe(false)

    expect(
      canTransitionTravelStatus({
        purpose: AppointmentPurpose.SURGERY,
        appointmentStatus: AppointmentStatus.CONFIRMED,
        current: TravelReadinessStatus.READY_TO_TRAVEL,
        next: TravelReadinessStatus.CONFIRMED_TRAVEL,
        role: Role.CLIENT,
      }),
    ).toBe(true)
  })

  it('allows doctors and hospitals to advance surgery travel readiness on open appointments', () => {
    expect(
      canTransitionTravelStatus({
        purpose: AppointmentPurpose.SURGERY,
        appointmentStatus: AppointmentStatus.CONFIRMED,
        current: TravelReadinessStatus.PENDING_PREP,
        next: TravelReadinessStatus.READY_TO_TRAVEL,
        role: Role.DOCTOR,
      }),
    ).toBe(true)

    expect(
      canTransitionTravelStatus({
        purpose: AppointmentPurpose.SURGERY,
        appointmentStatus: AppointmentStatus.CONFIRMED,
        current: TravelReadinessStatus.CONFIRMED_TRAVEL,
        next: TravelReadinessStatus.ARRIVED,
        role: Role.FACILITY,
      }),
    ).toBe(true)

    expect(
      canTransitionTravelStatus({
        purpose: AppointmentPurpose.SURGERY,
        appointmentStatus: AppointmentStatus.CANCELLED,
        current: TravelReadinessStatus.PENDING_PREP,
        next: TravelReadinessStatus.READY_TO_TRAVEL,
        role: Role.DOCTOR,
      }),
    ).toBe(false)

    expect(
      canTransitionTravelStatus({
        purpose: AppointmentPurpose.CONSULTATION,
        appointmentStatus: AppointmentStatus.CONFIRMED,
        current: TravelReadinessStatus.NOT_REQUIRED,
        next: TravelReadinessStatus.READY_TO_TRAVEL,
        role: Role.DOCTOR,
      }),
    ).toBe(false)
  })

  it('normalizes optional text inputs', () => {
    expect(cleanOptionalText(undefined, 100)).toBeUndefined()
    expect(cleanOptionalText('   ', 100)).toBeNull()
    expect(cleanOptionalText('  Knee surgery  ', 100)).toBe('Knee surgery')
    expect(cleanOptionalText('abcdef', 3)).toBe('abc')
  })
})
