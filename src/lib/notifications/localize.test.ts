import { describe, expect, it } from 'vitest'
import { getNotificationIcon, localizeNotification } from '@/lib/notifications/localize'

describe('notifications/localize', () => {
  it('returns localized title and body when translation keys exist', () => {
    const dict: Record<string, string> = {
      'items.DOCTOR_APPROVED.title': 'Account Verified',
      'items.DOCTOR_APPROVED.body': 'You can now accept patients.',
    }
    const res = localizeNotification(
      { type: 'DOCTOR_APPROVED', title: 'Arabic fallback', body: 'Arabic body' },
      (k) => dict[k],
      (k) => k in dict,
    )
    expect(res).toEqual({
      title: 'Account Verified',
      body: 'You can now accept patients.',
    })
  })

  it('falls back to original title and body for unknown notification types', () => {
    const res = localizeNotification(
      { type: 'CUSTOM_UNKNOWN', title: 'Fallback Title', body: 'Fallback Body' },
      (k) => k,
      () => false,
    )
    expect(res).toEqual({
      title: 'Fallback Title',
      body: 'Fallback Body',
    })
  })

  it('maps newly added notification types to non-default icons', () => {
    expect(getNotificationIcon('FACILITY_APPROVED')).not.toBe('🔔')
    expect(getNotificationIcon('WITHDRAWAL_COMPLETED')).not.toBe('🔔')
    expect(getNotificationIcon('MEDICAL_RECORD_ISSUED')).not.toBe('🔔')
    expect(getNotificationIcon('ACCOUNT_SUSPENDED')).not.toBe('🔔')
    expect(getNotificationIcon('VERIFICATION_RISK_ALERT')).not.toBe('🔔')
    expect(getNotificationIcon('PREMIO_ACTIVATED')).not.toBe('🔔')
    expect(getNotificationIcon('UNKNOWN_TYPE')).toBe('🔔')
  })
})
