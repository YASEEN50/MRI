import { describe, expect, it } from 'vitest'
import {
  instantRecoveryHref,
  isKnownAppRoute,
  isStaleChunkError,
  nextStaleRecoveryState,
  parseStaleRecoveryState,
  shouldAutoRecoverFrom404,
  shouldRecoverFromChunkError,
  staleRecoveryUrl,
} from './stale-recovery-rules'

describe('stale 404 recovery rules', () => {
  it('recognizes the instant routes from the bug report', () => {
    expect(isKnownAppRoute('/consult-now')).toBe(true)
    expect(isKnownAppRoute('/dashboard/doctor/instant-consult')).toBe(true)
  })

  it('does not treat unknown URLs as known routes', () => {
    expect(isKnownAppRoute('/no-such-page')).toBe(false)
    expect(isKnownAppRoute('/consultnowx')).toBe(false)
    expect(isKnownAppRoute('/')).toBe(false)
    expect(isKnownAppRoute('')).toBe(false)
  })

  it('auto-recovers with cooldown and attempt cap, never for unknown routes', () => {
    const now = 2_000_000
    const fresh = { attempts: 0, lastAt: null }
    expect(shouldAutoRecoverFrom404('/consult-now', fresh, now)).toBe(true)
    expect(shouldAutoRecoverFrom404('/no-such-page', fresh, now)).toBe(false)
    // Within cooldown: blocked (no reload loop).
    expect(
      shouldAutoRecoverFrom404('/consult-now', { attempts: 1, lastAt: now - 2_000 }, now),
    ).toBe(false)
    // After cooldown: allowed again (long-lived Pi session, new deploy).
    expect(
      shouldAutoRecoverFrom404('/consult-now', { attempts: 1, lastAt: now - 12_000 }, now),
    ).toBe(true)
    // Attempt cap reached: manual button only, no infinite reloads.
    expect(
      shouldAutoRecoverFrom404('/consult-now', { attempts: 3, lastAt: now - 60_000 }, now),
    ).toBe(false)
  })

  it('treats the legacy once-per-session flag as fresh', () => {
    // The old '1' flag stranded users; it must not block new recovery.
    expect(parseStaleRecoveryState('1')).toEqual({ attempts: 0, lastAt: null })
    expect(parseStaleRecoveryState(null)).toEqual({ attempts: 0, lastAt: null })
    expect(parseStaleRecoveryState('garbage')).toEqual({ attempts: 0, lastAt: null })
    expect(parseStaleRecoveryState('{"attempts":2,"lastAt":123}')).toEqual({
      attempts: 2,
      lastAt: 123,
    })
    expect(nextStaleRecoveryState({ attempts: 1, lastAt: 5 }, 99)).toEqual({
      attempts: 2,
      lastAt: 99,
    })
  })

  it('builds a cache-busting recovery URL preserving other params', () => {
    expect(staleRecoveryUrl('/consult-now', '', 42)).toBe('/consult-now?_mri_recover=42')
    expect(staleRecoveryUrl('/dashboard/doctor/instant-consult', '?lang=ar', 42)).toBe(
      '/dashboard/doctor/instant-consult?lang=ar&_mri_recover=42',
    )
  })

  it('maps instant paths to their real page, including the exact doctor path', () => {
    expect(instantRecoveryHref('/dashboard/doctor/instant-consult')).toBe(
      '/dashboard/doctor/instant-consult',
    )
    expect(instantRecoveryHref('/dashboard/doctor/instant')).toBe(
      '/dashboard/doctor/instant-consult',
    )
    expect(instantRecoveryHref('/consult-now')).toBe('/consult-now')
    expect(instantRecoveryHref('/instant-consult')).toBe('/consult-now')
    expect(instantRecoveryHref('/doctors')).toBeNull()
  })

  it('detects stale chunk errors only', () => {
    expect(isStaleChunkError('ChunkLoadError: Loading chunk 42 failed')).toBe(true)
    expect(isStaleChunkError('Failed to load chunk /_next/static/x.js')).toBe(true)
    expect(isStaleChunkError('Network request failed')).toBe(false)
    expect(isStaleChunkError('')).toBe(false)
  })

  it('recovers from a chunk error at most once per cooldown', () => {
    const now = 1_000_000
    expect(shouldRecoverFromChunkError('ChunkLoadError', null, now)).toBe(true)
    expect(shouldRecoverFromChunkError('ChunkLoadError', now - 5_000, now)).toBe(false)
    expect(shouldRecoverFromChunkError('ChunkLoadError', now - 120_000, now)).toBe(true)
    expect(shouldRecoverFromChunkError('some other error', null, now)).toBe(false)
  })
})
