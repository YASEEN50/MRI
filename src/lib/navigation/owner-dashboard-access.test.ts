import { describe, expect, it } from 'vitest'
import { isOwnerAllowedDashboardPath } from './owner-dashboard-access'

describe('isOwnerAllowedDashboardPath', () => {
  it('allows the owner into support tickets and a single ticket', () => {
    expect(isOwnerAllowedDashboardPath('/dashboard/support')).toBe(true)
    expect(isOwnerAllowedDashboardPath('/dashboard/support/abc-123')).toBe(true)
  })

  it('keeps previously allowed owner dashboard areas', () => {
    expect(isOwnerAllowedDashboardPath('/dashboard/admin/pending')).toBe(true)
    expect(isOwnerAllowedDashboardPath('/dashboard/client/appointments')).toBe(true)
    expect(isOwnerAllowedDashboardPath('/dashboard/case/1')).toBe(true)
  })

  it('still bounces other dashboard areas and lookalike prefixes', () => {
    expect(isOwnerAllowedDashboardPath('/dashboard')).toBe(false)
    expect(isOwnerAllowedDashboardPath('/dashboard/doctor')).toBe(false)
    expect(isOwnerAllowedDashboardPath('/dashboard/supportXYZ')).toBe(false)
    expect(isOwnerAllowedDashboardPath('/dashboard/administrator')).toBe(false)
  })
})
