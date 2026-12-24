export type PrescriptionOrigin = 'dashboard' | 'schedule' | 'case'

const ORIGINS = new Set<PrescriptionOrigin>(['dashboard', 'schedule', 'case'])

/** Prescriptions/reports may only be issued for confirmed or completed visits. */
export function canManagePrescription(status: string): boolean {
  return status === 'CONFIRMED' || status === 'COMPLETED'
}

export function normalizePrescriptionOrigin(
  value: string | null | undefined,
): PrescriptionOrigin {
  return value && ORIGINS.has(value as PrescriptionOrigin)
    ? (value as PrescriptionOrigin)
    : 'schedule'
}

/** Stable, bookmarkable route for one appointment's prescription/report. */
export function prescriptionHref(
  appointmentId: string,
  from: PrescriptionOrigin = 'schedule',
): string {
  return `/dashboard/doctor/prescription/${encodeURIComponent(appointmentId)}?from=${from}`
}

/** Schedule deep link that lands on (and highlights) the exact appointment. */
export function scheduleAppointmentHref(appointmentId: string): string {
  return `/dashboard/doctor/schedule?appointmentId=${encodeURIComponent(appointmentId)}`
}

/**
 * Safe return target for the prescription page. The origin is an allow-listed
 * enum, never a caller-supplied URL, so this cannot become an open redirect.
 */
export function prescriptionReturnHref(
  appointmentId: string,
  from: string | null | undefined,
): string {
  switch (normalizePrescriptionOrigin(from)) {
    case 'dashboard':
      return '/dashboard/doctor'
    case 'case':
      return `/dashboard/case/${encodeURIComponent(appointmentId)}`
    case 'schedule':
    default:
      return scheduleAppointmentHref(appointmentId)
  }
}
