import { Role } from '@prisma/client'
import { prisma } from '@/lib/prisma'

/** Roles that may book appointments / use patient services without changing primary role. */
export const PATIENT_CAPABLE_ROLES: Role[] = [
  Role.CLIENT,
  Role.OWNER,
  Role.ADMIN,
  Role.DOCTOR,
  Role.FACILITY,
]

export function canActAsPatient(role: Role | string | undefined): boolean {
  return !!role && PATIENT_CAPABLE_ROLES.includes(role as Role)
}

export function isStrictClientRole(role: Role | string | undefined): boolean {
  return role === Role.CLIENT
}

/** Appointment.clientId stores User.id — same for all patient-capable roles. */
export function isAppointmentOwner(userId: string, appointmentClientId: string): boolean {
  return userId === appointmentClientId
}

export async function getClientProfileId(userId: string): Promise<string | null> {
  const profile = await prisma.clientProfile.findUnique({
    where: { userId },
    select: { id: true },
  })
  return profile?.id ?? null
}

/** Create a minimal client profile for owner/admin personal care (does not change User.role). */
export async function ensureClientProfile(userId: string): Promise<{ id: string }> {
  const existing = await prisma.clientProfile.findUnique({
    where: { userId },
    select: { id: true },
  })
  if (existing) return existing

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { piUsername: true, email: true },
  })

  const fromPi = user?.piUsername?.replace(/^@/, '')
  const fromEmail = user?.email?.split('@')[0]
  const display = fromPi || fromEmail || 'مستخدم'

  return prisma.clientProfile.create({
    data: {
      userId,
      firstName: display.slice(0, 50),
      lastName: 'MRI',
    },
    select: { id: true },
  })
}

export async function requireClientProfileId(userId: string): Promise<string> {
  const profile = await ensureClientProfile(userId)
  return profile.id
}

/**
 * Client details are collected at booking time only (one-tap signup).
 * A real profile needs the onboarding-required fields; the minimal
 * auto-created profile (name only) does not count.
 */
export async function hasCompleteClientProfile(userId: string): Promise<boolean> {
  const profile = await prisma.clientProfile.findUnique({
    where: { userId },
    select: { firstName: true, phone: true, gender: true },
  })
  return !!(profile?.firstName && profile.phone && profile.gender)
}

export const CLIENT_PROFILE_REQUIRED_CODE = 'CLIENT_PROFILE_REQUIRED'
