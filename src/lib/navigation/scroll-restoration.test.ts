import { describe, expect, it } from 'vitest'
import {
  isBackForwardNavigation,
  scrollStorageKey,
  shouldApplyRestore,
  shouldRecordScroll,
} from './scroll-restoration'

describe('scrollStorageKey', () => {
  it('keys by pathname and search', () => {
    expect(scrollStorageKey('/doctors', '')).toBe('scroll-pos:/doctors')
    expect(scrollStorageKey('/doctors', 'city=riyadh')).toBe('scroll-pos:/doctors?city=riyadh')
  })
})

describe('shouldRecordScroll', () => {
  it('records while the route is still in the address bar', () => {
    expect(shouldRecordScroll('/doctors', '/doctors')).toBe(true)
  })

  it('does not record the next page position over the route left behind', () => {
    // Next.js scrolls the new page to the top before the old effect cleanup;
    // recording then would overwrite the saved spot with 0.
    expect(shouldRecordScroll('/doctors', '/doctors/123')).toBe(false)
    expect(shouldRecordScroll('/dashboard', '/login')).toBe(false)
  })
})

describe('isBackForwardNavigation', () => {
  it('restores only for back/forward document loads', () => {
    expect(isBackForwardNavigation('back_forward')).toBe(true)
    expect(isBackForwardNavigation('navigate')).toBe(false)
    expect(isBackForwardNavigation('reload')).toBe(false)
    expect(isBackForwardNavigation(undefined)).toBe(false)
  })
})

describe('shouldApplyRestore', () => {
  it('retries while async content has not expanded the page to the target', () => {
    expect(shouldApplyRestore(0, 900)).toBe(true)
    expect(shouldApplyRestore(400, 900)).toBe(true)
  })

  it('never yanks back once the target is reached or scrolled past', () => {
    expect(shouldApplyRestore(900, 900)).toBe(false)
    expect(shouldApplyRestore(899, 900)).toBe(false)
    expect(shouldApplyRestore(1400, 900)).toBe(false)
  })
})
