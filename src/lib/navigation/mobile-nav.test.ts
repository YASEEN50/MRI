import { describe, expect, it } from 'vitest'
import {
  buildMobileNavItems,
  isMobileNavItemActive,
  shouldHideMobileBottomNav,
} from '@/lib/navigation/mobile-nav'

describe('navigation/mobile-nav', () => {
  it('hides bottom nav on auth, onboarding, chat, and video call routes', () => {
    expect(shouldHideMobileBottomNav('/login')).toBe(true)
    expect(shouldHideMobileBottomNav('/register')).toBe(true)
    expect(shouldHideMobileBottomNav('/onboarding/doctor')).toBe(true)
    expect(shouldHideMobileBottomNav('/dashboard/client/chat')).toBe(true)
    expect(shouldHideMobileBottomNav('/dashboard/doctor/chat')).toBe(true)
    expect(shouldHideMobileBottomNav('/appointments/apt-1/video')).toBe(true)
    expect(shouldHideMobileBottomNav('/consult-now/c-9/video')).toBe(true)
    expect(shouldHideMobileBottomNav('/')).toBe(false)
    expect(shouldHideMobileBottomNav('/doctors')).toBe(false)
    expect(shouldHideMobileBottomNav('/notifications')).toBe(false)
  })

  it('builds 5 role-specific items including a highlighted center action and notifications', () => {
    for (const role of ['CLIENT', 'DOCTOR', 'FACILITY', 'ADMIN', 'OWNER']) {
      const items = buildMobileNavItems(role)
      expect(items).toHaveLength(5)
      expect(items[2]?.highlight).toBe(true)
      expect(items[4]?.href).toBe('/notifications')
    }
    expect(buildMobileNavItems('CLIENT')[2]?.href).toBe('/consult-now')
    expect(buildMobileNavItems('DOCTOR')[2]?.href).toBe('/dashboard/doctor/instant-consult')
    expect(buildMobileNavItems('OWNER')[2]?.href).toBe('/owner')
  })

  it('matches active routes cleanly with segment boundaries', () => {
    expect(isMobileNavItemActive('/', '/')).toBe(true)
    expect(isMobileNavItemActive('/doctors', '/')).toBe(false)
    expect(isMobileNavItemActive('/doctors/123', '/doctors')).toBe(true)
    expect(isMobileNavItemActive('/doctors-map', '/doctors')).toBe(false)
    expect(isMobileNavItemActive('/notifications', '/notifications')).toBe(true)
  })
})
