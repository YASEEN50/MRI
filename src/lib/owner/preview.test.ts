import { describe, expect, it } from 'vitest'
import { Role } from '@prisma/client'
import {
  canOwnerSelfBook,
  isOwnerPreviewSession,
  resolveOwnerPreviewRedirect,
} from '@/lib/owner/preview'

describe('owner preview helpers', () => {
  it('routes preview roles to their corresponding dashboards', () => {
    expect(resolveOwnerPreviewRedirect(Role.DOCTOR)).toBe('/dashboard/doctor')
    expect(resolveOwnerPreviewRedirect(Role.FACILITY)).toBe('/dashboard/facility/overview')
    expect(resolveOwnerPreviewRedirect(Role.CLIENT)).toBe('/dashboard/client/appointments')
  })

  it('allows self-booking strictly for real OWNER database role', () => {
    expect(
      canOwnerSelfBook({ realDbRole: Role.OWNER, targetOwnerUserId: 'u-1', actorUserId: 'u-1' }),
    ).toBe(true)
    expect(
      canOwnerSelfBook({ realDbRole: Role.CLIENT, targetOwnerUserId: 'u-1', actorUserId: 'u-1' }),
    ).toBe(false)
    expect(
      canOwnerSelfBook({ realDbRole: Role.DOCTOR, targetOwnerUserId: 'u-1', actorUserId: 'u-1' }),
    ).toBe(false)
    expect(
      canOwnerSelfBook({ realDbRole: Role.CLIENT, targetOwnerUserId: 'u-2', actorUserId: 'u-1' }),
    ).toBe(true)
  })

  it('detects owner preview sessions safely', () => {
    expect(isOwnerPreviewSession({ role: Role.OWNER, isOwnerPreview: false })).toBe(true)
    expect(isOwnerPreviewSession({ role: Role.CLIENT, isOwnerPreview: true })).toBe(true)
    expect(isOwnerPreviewSession({ role: Role.CLIENT, isOwnerPreview: false })).toBe(false)
    expect(isOwnerPreviewSession(null)).toBe(false)
  })
})
