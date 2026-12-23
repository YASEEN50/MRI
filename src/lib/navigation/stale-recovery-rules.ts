/**
 * Rules for recovering from a transient 404 caused by a stale client
 * router cache after a fresh deployment (seen in Pi Browser: after a
 * Jitsi video call and back navigation, tapping "Instant" rendered
 * the 404 page for a route that exists, then worked moments later).
 *
 * Diagnosis by Google Gemini, reviewed and narrowed here: only known
 * app routes may auto-recover, with a cooldown and a small attempt
 * cap per path, so a genuine unknown URL still shows the 404 page
 * untouched and a genuinely broken route cannot reload forever.
 *
 * 2026-12-23 follow-up: the original once-per-session flag stranded
 * the user in a long-lived Pi Browser session — the flag was consumed
 * by an earlier transient 404, later taps stayed on a dead 404 with
 * no recovery button (the button hid itself on the exact instant
 * path). Gemini's revised design (time-cooldown + always-visible
 * manual recovery + hard navigation for the Instant button) is
 * implemented with an attempt cap and cache-busting recovery URL.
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

export interface StaleRecoveryState {
  attempts: number
  lastAt: number | null
}

export const STALE_RECOVERY_COOLDOWN_MS = 10_000
export const STALE_RECOVERY_MAX_ATTEMPTS = 3
export const STALE_RECOVERY_PARAM = '_mri_recover'

/**
 * Parse the sessionStorage recovery state. The legacy value '1'
 * (once-per-session flag from the first fix) is treated as fresh:
 * that flag is exactly what stranded users whose session outlived
 * several deployments, so it must not block the new recovery.
 */
export function parseStaleRecoveryState(raw: string | null): StaleRecoveryState {
  if (!raw || raw === '1') return { attempts: 0, lastAt: null }
  try {
    const parsed = JSON.parse(raw) as Partial<StaleRecoveryState>
    const attempts =
      typeof parsed.attempts === 'number' && parsed.attempts > 0
        ? Math.floor(parsed.attempts)
        : 0
    const lastAt =
      typeof parsed.lastAt === 'number' && Number.isFinite(parsed.lastAt)
        ? parsed.lastAt
        : null
    return { attempts, lastAt }
  } catch {
    return { attempts: 0, lastAt: null }
  }
}

export function nextStaleRecoveryState(
  state: StaleRecoveryState,
  now: number,
): StaleRecoveryState {
  return { attempts: state.attempts + 1, lastAt: now }
}

/**
 * Decide whether the 404 page should hard-reload to resync with the
 * current deployment: known routes only, at most
 * STALE_RECOVERY_MAX_ATTEMPTS times per path per session, at least
 * STALE_RECOVERY_COOLDOWN_MS apart. The manual recovery button on
 * the 404 page remains available after auto-recovery is exhausted.
 */
export function shouldAutoRecoverFrom404(
  pathname: string,
  state: StaleRecoveryState,
  now: number = Date.now(),
): boolean {
  if (!isKnownAppRoute(pathname)) return false
  if (state.attempts >= STALE_RECOVERY_MAX_ATTEMPTS) return false
  if (state.lastAt !== null && now - state.lastAt <= STALE_RECOVERY_COOLDOWN_MS) {
    return false
  }
  return true
}

/**
 * Cache-busting recovery URL: Pi Browser may serve the same URL from
 * its WebView cache/bfcache, so a plain replace() can resync to
 * nothing. The timestamp param forces a fresh document; the target
 * page strips it on mount.
 */
export function staleRecoveryUrl(
  pathname: string,
  search: string,
  now: number,
): string {
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search)
  params.set(STALE_RECOVERY_PARAM, String(now))
  return `${pathname}?${params.toString()}`
}

/** Instant-consult paths (patient + doctor, incl. legacy aliases). */
export function instantRecoveryHref(pathname: string): string | null {
  if (pathname.startsWith('/dashboard/doctor/instant')) {
    return '/dashboard/doctor/instant-consult'
  }
  if (
    pathname === '/consult-now' ||
    pathname.startsWith('/consult-now/') ||
    pathname === '/consult' ||
    pathname.startsWith('/instant')
  ) {
    return '/consult-now'
  }
  return null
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
