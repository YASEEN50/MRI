import { describe, expect, it } from 'vitest'
import {
  activeMobileNavKey,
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

  it('builds the approved 4-item bar per role, ending in account', () => {
    for (const role of ['CLIENT', 'DOCTOR', 'FACILITY', 'ADMIN', 'OWNER']) {
      const items = buildMobileNavItems(role)
      expect(items).toHaveLength(4)
      expect(items[0]?.href).toBe(role === 'DOCTOR' ? '/dashboard/doctor' : '/')
      expect(items[3]?.href).toBe('/profile')
      expect(items.some((i) => i.href === '/notifications')).toBe(false)
    }
    expect(buildMobileNavItems('CLIENT').map((i) => i.href)).toEqual([
      '/',
      '/dashboard/client/appointments',
      '/dashboard/client/medical-records',
      '/profile',
    ])
    expect(buildMobileNavItems('DOCTOR')[2]?.href).toBe('/dashboard/doctor/instant-consult')
    expect(buildMobileNavItems('OWNER')[1]?.href).toBe('/owner')
  })

  it('highlights the doctor board only outside its more specific tabs', () => {
    const doctor = buildMobileNavItems('DOCTOR')
    expect(activeMobileNavKey('/dashboard/doctor', doctor)).toBe('board')
    expect(activeMobileNavKey('/dashboard/doctor/schedule', doctor)).toBe('schedule')
  })

  it('highlights only the longest matching href', () => {
    const owner = buildMobileNavItems('OWNER')
    expect(activeMobileNavKey('/owner/finance', owner)).toBe('finance')
    expect(activeMobileNavKey('/owner', owner)).toBe('owner')
    expect(activeMobileNavKey('/', owner)).toBe('home')
    expect(activeMobileNavKey('/doctors', owner)).toBeNull()
  })

  it('matches active routes cleanly with segment boundaries', () => {
    expect(isMobileNavItemActive('/', '/')).toBe(true)
    expect(isMobileNavItemActive('/doctors', '/')).toBe(false)
    expect(isMobileNavItemActive('/doctors/123', '/doctors')).toBe(true)
    expect(isMobileNavItemActive('/doctors-map', '/doctors')).toBe(false)
    expect(isMobileNavItemActive('/notifications', '/notifications')).toBe(true)
  })
})
