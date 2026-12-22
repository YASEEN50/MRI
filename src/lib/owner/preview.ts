import { Role } from '@prisma/client'

export type OwnerPreviewTargetRole = 'DOCTOR' | 'FACILITY' | 'CLIENT' | 'OWNER'

export const OWNER_PREVIEW_TARGET_ROLES: readonly OwnerPreviewTargetRole[] = [
  'DOCTOR',
  'FACILITY',
  'CLIENT',
  'OWNER',
] as const

export function resolveOwnerPreviewRedirect(role: Role | string): string {
  if (role === Role.FACILITY) return '/dashboard/facility/overview'
  if (role === Role.CLIENT) return '/dashboard/client/appointments'
  return '/dashboard/doctor'
}

export function canOwnerSelfBook(params: {
  realDbRole: Role | string | null | undefined
  targetOwnerUserId: string | null | undefined
  actorUserId: string
}): boolean {
  if (!params.targetOwnerUserId || params.targetOwnerUserId !== params.actorUserId) {
    return true
  }
  return params.realDbRole === Role.OWNER
}

export function isOwnerPreviewSession(
  user?: { role?: string | null; isOwnerPreview?: boolean | null } | null,
): boolean {
  if (!user) return false
  return Boolean(user.isOwnerPreview) || user.role === Role.OWNER
}
