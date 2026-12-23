import { describe, expect, it } from 'vitest'
import {
  filterAndSortFollows,
  followNotificationDedupeKey,
  followerGrowth,
  isFollowTargetType,
  isSelfFollow,
  isWithinAvailabilityCooldown,
  newlyOpenedSlots,
  nextLikeCount,
  shouldNotifyFollower,
} from './rules'

describe('follow target rules', () => {
  it('accepts only doctor/facility target types', () => {
    expect(isFollowTargetType('DOCTOR')).toBe(true)
    expect(isFollowTargetType('FACILITY')).toBe(true)
    expect(isFollowTargetType('CLIENT')).toBe(false)
    expect(isFollowTargetType(null)).toBe(false)
  })

  it('prevents following yourself', () => {
    expect(isSelfFollow('u1', 'u1')).toBe(true)
    expect(isSelfFollow('u1', 'u2')).toBe(false)
  })
})

describe('follow notification rules', () => {
  const prefs = { mutedAll: false, notifyPublications: true, notifyAvailability: true }

  it('notifies by default with no saved preferences', () => {
    expect(shouldNotifyFollower({ prefs: null, targetMuted: false, kind: 'publication' })).toBe(true)
    expect(shouldNotifyFollower({ prefs: undefined, targetMuted: false, kind: 'availability' })).toBe(true)
  })

  it('honors per-target mute over everything', () => {
    expect(shouldNotifyFollower({ prefs, targetMuted: true, kind: 'publication' })).toBe(false)
  })

  it('honors global mute', () => {
    expect(
      shouldNotifyFollower({ prefs: { ...prefs, mutedAll: true }, targetMuted: false, kind: 'availability' }),
    ).toBe(false)
  })

  it('honors per-kind toggles independently', () => {
    const p = { ...prefs, notifyPublications: false }
    expect(shouldNotifyFollower({ prefs: p, targetMuted: false, kind: 'publication' })).toBe(false)
    expect(shouldNotifyFollower({ prefs: p, targetMuted: false, kind: 'availability' })).toBe(true)
  })

  it('builds stable dedupe keys', () => {
    expect(followNotificationDedupeKey('publication', 'p1')).toBe('follow:publication:p1')
    expect(followNotificationDedupeKey('availability', 'd1', 'DOCTOR')).toBe(
      'follow:availability:DOCTOR:d1',
    )
    expect(followNotificationDedupeKey('availability', 'd1', 'FACILITY')).toBe(
      'follow:availability:FACILITY:d1',
    )
  })

  it('caps availability notifications to one per day', () => {
    const now = new Date('2026-12-23T12:00:00Z')
    expect(isWithinAvailabilityCooldown(null, now)).toBe(false)
    expect(isWithinAvailabilityCooldown(new Date('2026-12-23T01:00:00Z'), now)).toBe(true)
    expect(isWithinAvailabilityCooldown(new Date('2026-12-22T11:59:00Z'), now)).toBe(false)
  })
})

describe('newly opened availability slots', () => {
  const slot = (dayOfWeek: string, startTime = '09:00', endTime = '12:00', isActive = true) => ({
    dayOfWeek, startTime, endTime, isActive,
  })

  it('returns nothing for an unchanged schedule', () => {
    const schedule = [slot('SUNDAY'), slot('MONDAY')]
    expect(newlyOpenedSlots(schedule, schedule)).toEqual([])
  })

  it('returns nothing when slots are only removed or deactivated', () => {
    expect(newlyOpenedSlots([slot('SUNDAY'), slot('MONDAY')], [slot('SUNDAY')])).toEqual([])
    expect(newlyOpenedSlots([slot('SUNDAY')], [slot('SUNDAY', '09:00', '12:00', false)])).toEqual([])
  })

  it('normalizes time formats and dedupes repeated slots', () => {
    const previous = [slot('SUNDAY', '9:00', '12:00:00')]
    const next = [slot('sunday', '09:00', '12:00'), slot('MONDAY'), slot('MONDAY')]
    expect(newlyOpenedSlots(previous, next).map((s) => s.dayOfWeek)).toEqual(['MONDAY'])
  })

  it('detects added days, extended hours and reactivated slots', () => {
    const previous = [slot('SUNDAY'), slot('MONDAY', '09:00', '12:00', false)]
    const next = [slot('SUNDAY'), slot('MONDAY'), slot('TUESDAY', '16:00', '20:00')]
    expect(newlyOpenedSlots(previous, next).map((s) => s.dayOfWeek)).toEqual(['MONDAY', 'TUESDAY'])
  })
})

describe('follower growth', () => {
  it('computes joined count and percentage', () => {
    expect(followerGrowth({ total: 120, joinedInWindow: 20 })).toEqual({ joined: 20, percent: 20 })
  })

  it('clamps joined count when older followers unfollowed in the window', () => {
    expect(followerGrowth({ total: 10, joinedInWindow: 15 })).toEqual({ joined: 10, percent: null })
  })

  it('returns null percent when there was no prior base', () => {
    expect(followerGrowth({ total: 5, joinedInWindow: 5 })).toEqual({ joined: 5, percent: null })
    expect(followerGrowth({ total: 0, joinedInWindow: 0 })).toEqual({ joined: 0, percent: null })
  })
})

describe('my follows search and sort', () => {
  const items = [
    { name: 'Dr. Sara', rating: 4.5, followedAt: '2026-12-20T00:00:00Z' },
    { name: 'City Hospital', rating: 4.9, followedAt: '2026-12-22T00:00:00Z' },
    { name: 'Dr. Omar', rating: 4.1, followedAt: '2026-12-21T00:00:00Z' },
  ]

  it('sorts by most recently followed by default', () => {
    expect(filterAndSortFollows(items, '', 'recent').map((i) => i.name)).toEqual([
      'City Hospital', 'Dr. Omar', 'Dr. Sara',
    ])
  })

  it('sorts by name and rating', () => {
    expect(filterAndSortFollows(items, '', 'name')[0].name).toBe('City Hospital')
    expect(filterAndSortFollows(items, '', 'rating')[0].name).toBe('City Hospital')
  })

  it('filters by search text case-insensitively', () => {
    expect(filterAndSortFollows(items, 'dr.', 'recent')).toHaveLength(2)
    expect(filterAndSortFollows(items, 'zzz', 'recent')).toHaveLength(0)
  })
})

describe('publication like counter', () => {
  it('increments and decrements without going below zero', () => {
    expect(nextLikeCount(3, true)).toBe(4)
    expect(nextLikeCount(3, false)).toBe(2)
    expect(nextLikeCount(0, false)).toBe(0)
  })
})
