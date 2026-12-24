import { describe, expect, it } from 'vitest'
import { buildNavigationTrail, resolveBackHref } from '@/lib/navigation/breadcrumbs'

describe('resolveBackHref', () => {
  it('returns home from role dashboard landing pages', () => {
    expect(resolveBackHref('/owner', 'OWNER')).toBe('/')
    expect(resolveBackHref('/dashboard/doctor/schedule', 'DOCTOR')).toBe('/')
    expect(resolveBackHref('/dashboard/client/appointments', 'CLIENT')).toBe('/')
    expect(resolveBackHref('/dashboard/facility/overview', 'FACILITY')).toBe('/')
    expect(resolveBackHref('/dashboard/admin/verification', 'ADMIN')).toBe('/')
  })

  it('returns parent dashboard page for nested routes', () => {
    expect(resolveBackHref('/owner/ads', 'OWNER')).toBe('/owner')
    expect(resolveBackHref('/owner/finance', 'OWNER')).toBe('/owner')
    expect(resolveBackHref('/owner/audit-logs', 'OWNER')).toBe('/owner')
    expect(resolveBackHref('/dashboard/doctor/instant-consult', 'DOCTOR')).toBe(
      '/dashboard/doctor/schedule',
    )
    expect(resolveBackHref('/dashboard/client/medical-records', 'CLIENT')).toBe(
      '/dashboard/client/appointments',
    )
  })

  it('returns home from public list pages', () => {
    expect(resolveBackHref('/doctors')).toBe('/')
    expect(resolveBackHref('/publications')).toBe('/')
    expect(resolveBackHref('/consult-now')).toBe('/')
  })

  it('hides back on root and auth entry pages', () => {
    expect(resolveBackHref('/')).toBeNull()
    expect(resolveBackHref('/login')).toBeNull()
    expect(resolveBackHref('/select-role')).toBeNull()
  })

  it('returns from a prescription to its exact origin', () => {
    expect(
      resolveBackHref('/dashboard/doctor/prescription/apt-1', 'DOCTOR', { from: 'case' }),
    ).toBe('/dashboard/case/apt-1')
    expect(
      resolveBackHref('/dashboard/doctor/prescription/apt-1', 'DOCTOR', { from: 'dashboard' }),
    ).toBe('/dashboard/doctor')
    expect(resolveBackHref('/dashboard/doctor/prescription/apt-1', 'DOCTOR')).toBe(
      '/dashboard/doctor/schedule?appointmentId=apt-1',
    )
  })

  it('supports support tickets for all roles', () => {
    expect(resolveBackHref('/dashboard/support', 'DOCTOR')).toBe('/')
    expect(resolveBackHref('/dashboard/support/ticket-id', 'CLIENT')).toBe('/dashboard/support')
  })

  it('returns home and localized label for /notifications', () => {
    expect(resolveBackHref('/notifications', 'CLIENT')).toBe('/')
    const trail = buildNavigationTrail('/notifications', 'ar', 'CLIENT')
    expect(trail?.crumbs.at(-1)?.label).toBe('الإشعارات')
  })
})

describe('detail-page back targets never land on a non-existent route', () => {
  it('case file returns by role, never to /dashboard/case (no page)', () => {
    expect(resolveBackHref('/dashboard/case/apt-1', 'CLIENT')).toBe('/dashboard/client/appointments')
    expect(resolveBackHref('/dashboard/case/apt-1', 'DOCTOR')).toBe('/dashboard/doctor/schedule?appointmentId=apt-1')
    expect(resolveBackHref('/dashboard/case/apt-1', 'FACILITY')).toBe('/dashboard/facility/appointments')
    expect(resolveBackHref('/dashboard/case/apt-1', 'OWNER')).toBe('/owner')
    expect(resolveBackHref('/dashboard/case/apt-1', 'ADMIN')).toBe('/admin')
  })

  it('video/rating return to real lists, not the missing [id] parent', () => {
    expect(resolveBackHref('/appointments/apt-1/video', 'CLIENT')).toBe('/appointments')
    expect(resolveBackHref('/appointments/apt-1/rating', 'CLIENT')).toBe('/appointments')
    expect(resolveBackHref('/consult-now/apt-1/rating', 'CLIENT')).toBe('/consult-now')
  })

  it('breadcrumb crumbs never link dynamic or non-index intermediates', () => {
    const trail = buildNavigationTrail('/dashboard/case/apt-1', 'ar', 'CLIENT')
    expect(trail?.crumbs.every((c) => c.href !== '/dashboard/case')).toBe(true)
    const rx = buildNavigationTrail('/dashboard/doctor/prescription/apt-1', 'ar', 'DOCTOR', { from: 'case' })
    expect(rx?.crumbs.every((c) => c.href !== '/dashboard/doctor/prescription')).toBe(true)
    expect(rx?.backHref).toBe('/dashboard/case/apt-1')
  })
})
