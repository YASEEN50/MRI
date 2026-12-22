import { FacilityType, LabOrderStatus, Role } from '@prisma/client'

export const DIAGNOSTIC_FACILITY_TYPES: readonly FacilityType[] = [
  FacilityType.LABORATORY,
  FacilityType.HOSPITAL,
  FacilityType.MEDICAL_CENTER,
]

export function isDiagnosticFacilityType(type: FacilityType | string): boolean {
  return DIAGNOSTIC_FACILITY_TYPES.includes(type as FacilityType)
}

export function generateLabOrderCode(orderId: string, date = new Date()): string {
  const y = date.getUTCFullYear()
  const m = String(date.getUTCMonth() + 1).padStart(2, '0')
  const d = String(date.getUTCDate()).padStart(2, '0')
  const suffix = orderId.replace(/[^a-zA-Z0-9]/g, '').slice(0, 6).toUpperCase() || '000000'
  return `LAB-${y}${m}${d}-${suffix}`
}

export function normalizeLabTests(rawTests: string[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of rawTests) {
    const cleaned = raw.trim().replace(/\s+/g, ' ').slice(0, 120)
    if (!cleaned) continue
    const key = cleaned.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push(cleaned)
    if (out.length >= 20) break
  }
  return out
}

export const LAB_ORDER_TRANSITIONS: Record<LabOrderStatus, readonly LabOrderStatus[]> = {
  ORDERED: ['ACCEPTED', 'IN_PROGRESS', 'CANCELLED'],
  ACCEPTED: ['IN_PROGRESS', 'RESULT_UPLOADED', 'CANCELLED'],
  IN_PROGRESS: ['RESULT_UPLOADED', 'CANCELLED'],
  RESULT_UPLOADED: ['REVIEWED'],
  REVIEWED: [],
  CANCELLED: [],
}

export function canTransitionLabOrder(
  from: LabOrderStatus,
  to: LabOrderStatus,
  role: Role,
): boolean {
  if (!LAB_ORDER_TRANSITIONS[from].includes(to)) return false
  if (role === Role.ADMIN || role === Role.OWNER) return true
  if (to === 'ACCEPTED' || to === 'IN_PROGRESS' || to === 'RESULT_UPLOADED') {
    return role === Role.FACILITY
  }
  if (to === 'REVIEWED') {
    return role === Role.DOCTOR
  }
  if (to === 'CANCELLED') {
    return role === Role.DOCTOR || role === Role.FACILITY || role === Role.CLIENT
  }
  return false
}

export function canPatientUploadLabResult(status: LabOrderStatus): boolean {
  return (
    status === LabOrderStatus.ORDERED ||
    status === LabOrderStatus.ACCEPTED ||
    status === LabOrderStatus.IN_PROGRESS
  )
}

export function canFacilityUploadLabResult(status: LabOrderStatus): boolean {
  return (
    status === LabOrderStatus.ORDERED ||
    status === LabOrderStatus.ACCEPTED ||
    status === LabOrderStatus.IN_PROGRESS ||
    status === LabOrderStatus.RESULT_UPLOADED
  )
}

export const LAB_STATUS_STYLE: Record<LabOrderStatus, string> = {
  ORDERED: 'bg-sky-500/15 border-sky-500/30 text-sky-300',
  ACCEPTED: 'bg-indigo-500/15 border-indigo-500/30 text-indigo-300',
  IN_PROGRESS: 'bg-amber-500/15 border-amber-500/30 text-amber-300',
  RESULT_UPLOADED: 'bg-teal-500/15 border-teal-500/30 text-teal-300',
  REVIEWED: 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300',
  CANCELLED: 'bg-red-500/15 border-red-500/30 text-red-300',
}
