import { AppointmentPurpose, AppointmentStatus, Role, TravelReadinessStatus } from '@prisma/client'

export const APPOINTMENT_PURPOSES = [
  AppointmentPurpose.CONSULTATION,
  AppointmentPurpose.SURGERY,
  AppointmentPurpose.FOLLOW_UP,
  AppointmentPurpose.DIAGNOSTIC,
] as const

export const TRAVEL_READINESS_STATUSES = [
  TravelReadinessStatus.NOT_REQUIRED,
  TravelReadinessStatus.PENDING_PREP,
  TravelReadinessStatus.READY_TO_TRAVEL,
  TravelReadinessStatus.CONFIRMED_TRAVEL,
  TravelReadinessStatus.ARRIVED,
] as const

const PROVIDER_TRAVEL_ALLOWED: TravelReadinessStatus[] = [
  TravelReadinessStatus.PENDING_PREP,
  TravelReadinessStatus.READY_TO_TRAVEL,
  TravelReadinessStatus.CONFIRMED_TRAVEL,
  TravelReadinessStatus.ARRIVED,
]

const TERMINAL_APPOINTMENT_STATUSES: AppointmentStatus[] = [
  AppointmentStatus.CANCELLED,
  AppointmentStatus.COMPLETED,
  AppointmentStatus.NO_SHOW,
]

export function isSurgeryAppointment(purpose: AppointmentPurpose | string | null | undefined): boolean {
  return purpose === AppointmentPurpose.SURGERY
}

export function resolveInitialTravelStatus(
  purpose: AppointmentPurpose | string | null | undefined,
): TravelReadinessStatus {
  return isSurgeryAppointment(purpose)
    ? TravelReadinessStatus.PENDING_PREP
    : TravelReadinessStatus.NOT_REQUIRED
}

export function isAppointmentOpenForTravelUpdate(
  purpose: AppointmentPurpose | string | null | undefined,
  appointmentStatus: AppointmentStatus | string | null | undefined,
): boolean {
  if (!isSurgeryAppointment(purpose)) return false
  return !TERMINAL_APPOINTMENT_STATUSES.includes(appointmentStatus as AppointmentStatus)
}

export function canTransitionTravelStatus(params: {
  purpose: AppointmentPurpose
  appointmentStatus: AppointmentStatus
  current: TravelReadinessStatus
  next: TravelReadinessStatus
  role: Role
}): boolean {
  const { purpose, appointmentStatus, current, next, role } = params
  if (!isAppointmentOpenForTravelUpdate(purpose, appointmentStatus)) return false
  if (current === next) return true

  if (role === Role.DOCTOR || role === Role.FACILITY) {
    return PROVIDER_TRAVEL_ALLOWED.includes(next)
  }

  // Patients may confirm travel ONLY after a doctor or hospital clears them (READY_TO_TRAVEL).
  if (role === Role.CLIENT) {
    return (
      current === TravelReadinessStatus.READY_TO_TRAVEL &&
      next === TravelReadinessStatus.CONFIRMED_TRAVEL
    )
  }

  return false
}

export function cleanOptionalText(value: string | null | undefined, maxLen: number): string | null | undefined {
  if (value === undefined) return undefined
  if (value === null) return null
  const trimmed = value.trim()
  if (!trimmed) return null
  return trimmed.slice(0, maxLen)
}
