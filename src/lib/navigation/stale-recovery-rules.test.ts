import { describe, expect, it } from 'vitest'
import {
  isKnownAppRoute,
  isStaleChunkError,
  shouldAutoRecoverFrom404,
  shouldRecoverFromChunkError,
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

  it('auto-recovers once per known path, never twice', () => {
    expect(shouldAutoRecoverFrom404('/consult-now', false)).toBe(true)
    expect(shouldAutoRecoverFrom404('/consult-now', true)).toBe(false)
    expect(shouldAutoRecoverFrom404('/no-such-page', false)).toBe(false)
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
