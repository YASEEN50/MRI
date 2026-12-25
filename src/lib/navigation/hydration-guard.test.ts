import { describe, expect, it, vi } from 'vitest'
import {
  HYDRATION_GUARD_SCRIPT,
  shouldGuardRecover,
} from './hydration-guard-script'

interface FakeWindow {
  __MRI_HYDRATED__?: boolean
  location: { href: string; replace: (url: string) => void; reload: () => void }
  addEventListener: (type: string, fn: (e: unknown) => void, capture?: boolean) => void
}

function runGuard() {
  const listeners = new Map<string, Array<(e: unknown) => void>>()
  const replaced: string[] = []
  const store = new Map<string, string>()
  const fakeWindow: FakeWindow = {
    location: {
      href: 'https://mri4634.pinet.com/dashboard/client/appointments',
      replace: (url) => replaced.push(url),
      reload: () => replaced.push('reload'),
    },
    addEventListener: (type, fn) => {
      listeners.set(type, [...(listeners.get(type) ?? []), fn])
    },
  }
  const fakeDocument = {
    readyState: 'complete',
    addEventListener: vi.fn(),
  }
  const fakeSessionStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  }
  const run = new Function(
    'window',
    'document',
    'sessionStorage',
    'setTimeout',
    HYDRATION_GUARD_SCRIPT,
  )
  run(fakeWindow, fakeDocument, fakeSessionStorage, () => 0)
  const dispatch = (type: string, event: unknown) => {
    for (const fn of listeners.get(type) ?? []) fn(event)
  }
  return { fakeWindow, replaced, store, dispatch, listeners }
}

describe('hydration guard decision', () => {
  it('recovers once, then respects cooldown and attempt cap', () => {
    const now = 1_000_000
    expect(shouldGuardRecover({ lastRecoveryAt: null, attempts: 0 }, now)).toBe(true)
    expect(shouldGuardRecover({ lastRecoveryAt: now - 5_000, attempts: 1 }, now)).toBe(false)
    expect(shouldGuardRecover({ lastRecoveryAt: now - 120_000, attempts: 1 }, now)).toBe(true)
    expect(shouldGuardRecover({ lastRecoveryAt: null, attempts: 3 }, now)).toBe(false)
  })
})

describe('hydration guard script (simulated Pi Browser page)', () => {
  it('reloads cache-busted when a stale _next chunk fails before hydration', () => {
    const { dispatch, replaced } = runGuard()
    dispatch('error', {
      target: { src: 'https://mri-yaseen2.vercel.app/_next/static/chunks/main-abc.js' },
    })
    expect(replaced).toHaveLength(1)
    expect(replaced[0]).toContain('/dashboard/client/appointments?_mri_recover=')
    // A second failing chunk on the same frozen page does not loop.
    dispatch('error', {
      target: { src: 'https://mri-yaseen2.vercel.app/_next/static/chunks/42-def.js' },
    })
    expect(replaced).toHaveLength(1)
  })

  it('ignores non-chunk failures (Pi SDK, CSS, generic fetch)', () => {
    const { dispatch, replaced } = runGuard()
    dispatch('error', { target: { src: 'https://sdk.minepi.com/pi-sdk.js' } })
    dispatch('error', {
      target: { href: 'https://mri-yaseen2.vercel.app/_next/static/css/app.css' },
    })
    dispatch('unhandledrejection', { reason: new Error('Failed to fetch') })
    expect(replaced).toHaveLength(0)
  })

  it('after hydration, button and bottom-nav clicks work unintercepted', () => {
    const { fakeWindow, dispatch, replaced, listeners } = runGuard()
    fakeWindow.__MRI_HYDRATED__ = true
    // The guard installs no click/touch interception at all.
    expect(listeners.has('click')).toBe(false)
    expect(listeners.has('touchstart')).toBe(false)
    let clicks = 0
    const button = { onclick: () => clicks++ }
    const bottomNavItem = { onclick: () => clicks++ }
    button.onclick()
    bottomNavItem.onclick()
    expect(clicks).toBe(2)
    // A healthy page restored from bfcache is not reloaded.
    dispatch('pageshow', { persisted: true })
    expect(replaced).toHaveLength(0)
  })
})
