/**
 * Rules for recovering from a transient 404 caused by a stale client
 * router cache after a fresh deployment (seen in Pi Browser: after a
 * Jitsi video call and back navigation, tapping "Instant" rendered
 * the 404 page for a route that exists, then worked moments later).
 *
 * Diagnosis by Google Gemini, reviewed and narrowed here: only known
 * app routes may auto-recover, exactly once per path per session, so
 * a genuine unknown URL still shows the 404 page untouched.
 */

const KNOWN_ROUTE_PREFIXES = [
  '/consult-now',
  '/dashboard',
  '/doctors',
  '/facilities',
  '/appointments',
  '/advertise',
  '/owner',
  '/admin',
  '/profile',
  '/notifications',
  '/messages',
  '/instant',
  '/consult',
] as const

export function isKnownAppRoute(pathname: string): boolean {
  if (!pathname || pathname === '/') return false
  return KNOWN_ROUTE_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  )
}

export function staleRecoveryKey(pathname: string): string {
  return `mri-stale-404-recovery:${pathname}`
}

/**
 * Decide whether the 404 page should hard-reload once to resync with
 * the current deployment. `alreadyTried` is the sessionStorage flag
 * for this exact path.
 */
export function shouldAutoRecoverFrom404(
  pathname: string,
  alreadyTried: boolean,
): boolean {
  if (alreadyTried) return false
  return isKnownAppRoute(pathname)
}

const CHUNK_ERROR_PATTERNS = [
  'ChunkLoadError',
  'Loading chunk',
  'Failed to load chunk',
  'error loading dynamically imported module',
  'Importing a module script failed',
] as const

/** True for stale-deployment chunk/RSC load failures worth one reload. */
export function isStaleChunkError(message: string): boolean {
  if (!message) return false
  return CHUNK_ERROR_PATTERNS.some((pattern) => message.includes(pattern))
}

export const CHUNK_RECOVERY_KEY = 'mri-chunk-recovery-at'
export const CHUNK_RECOVERY_COOLDOWN_MS = 60_000

export function shouldRecoverFromChunkError(
  message: string,
  lastRecoveryAt: number | null,
  now: number,
): boolean {
  if (!isStaleChunkError(message)) return false
  if (lastRecoveryAt === null) return true
  return now - lastRecoveryAt > CHUNK_RECOVERY_COOLDOWN_MS
}
