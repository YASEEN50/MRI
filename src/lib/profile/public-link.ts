// Public page link for doctor / facility accounts.
// Patients have no public page (privacy), so they get null.

export type PublicProfileRole = 'DOCTOR' | 'FACILITY'

export function publicProfilePath(
  role: string | null | undefined,
  profileId: string | null | undefined,
): string | null {
  const id = profileId?.trim()
  if (!id) return null
  if (role === 'DOCTOR') return `/doctors/${encodeURIComponent(id)}`
  if (role === 'FACILITY') return `/facilities/${encodeURIComponent(id)}`
  return null
}

export function absolutePublicProfileUrl(
  origin: string | null | undefined,
  role: string | null | undefined,
  profileId: string | null | undefined,
): string | null {
  const path = publicProfilePath(role, profileId)
  if (!path) return null
  const base = origin?.trim().replace(/\/+$/, '')
  if (!base) return path
  return `${base}${path}`
}
