import { describe, expect, it } from 'vitest'
import {
  isBackForwardNavigation,
  scrollStorageKey,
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
