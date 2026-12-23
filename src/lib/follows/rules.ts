// Pure rules for profile follows, follow notifications and publication
// likes. Kept free of Prisma/Next imports so they are unit-testable and
// shared by the API routes and the notification service.

export type FollowTargetType = 'DOCTOR' | 'FACILITY'
export type FollowNotificationKind = 'publication' | 'availability'

export interface FollowNotificationPrefs {
  mutedAll: boolean
  notifyPublications: boolean
  notifyAvailability: boolean
}

export const DEFAULT_FOLLOW_NOTIFICATION_PREFS: FollowNotificationPrefs = {
  mutedAll: false,
  notifyPublications: true,
  notifyAvailability: true,
}

export function isFollowTargetType(value: unknown): value is FollowTargetType {
  return value === 'DOCTOR' || value === 'FACILITY'
}

/** A user may never follow their own doctor/facility profile. */
export function isSelfFollow(followerUserId: string, targetOwnerUserId: string): boolean {
  return followerUserId === targetOwnerUserId
}

/**
 * Whether a follower should receive a follow notification, honoring the
 * global mute, the per-kind toggles and the per-target mute.
 */
export function shouldNotifyFollower(params: {
  prefs: FollowNotificationPrefs | null | undefined
  targetMuted: boolean
  kind: FollowNotificationKind
}): boolean {
  if (params.targetMuted) return false
  const prefs = params.prefs ?? DEFAULT_FOLLOW_NOTIFICATION_PREFS
  if (prefs.mutedAll) return false
  return params.kind === 'publication' ? prefs.notifyPublications : prefs.notifyAvailability
}

/** Stable dedupe key stored on the notification row. */
export function followNotificationDedupeKey(
  kind: FollowNotificationKind,
  sourceId: string,
): string {
  return `follow:${kind}:${sourceId}`
}

/** Availability notifications are capped to one per target per day. */
export const AVAILABILITY_NOTIFICATION_COOLDOWN_MS = 24 * 60 * 60 * 1000

export function isWithinAvailabilityCooldown(
  lastNotifiedAt: Date | null | undefined,
  now: Date,
): boolean {
  if (!lastNotifiedAt) return false
  return now.getTime() - lastNotifiedAt.getTime() < AVAILABILITY_NOTIFICATION_COOLDOWN_MS
}

export interface AvailabilitySlotLike {
  dayOfWeek: string
  startTime: string
  endTime: string
  isActive: boolean
}

function slotKey(slot: AvailabilitySlotLike): string {
  return `${slot.dayOfWeek}|${slot.startTime}|${slot.endTime}`
}

/**
 * Slots that are newly bookable compared with the previous schedule:
 * active now and either absent before or previously inactive. Saving
 * the same schedule (or only removing slots) yields none, so followers
 * are never spammed by a no-op save.
 */
export function newlyOpenedSlots(
  previous: AvailabilitySlotLike[],
  next: AvailabilitySlotLike[],
): AvailabilitySlotLike[] {
  const previouslyActive = new Set(previous.filter((s) => s.isActive).map(slotKey))
  return next.filter((s) => s.isActive && !previouslyActive.has(slotKey(s)))
}

/** Follower growth over a window, as a count and a rounded percentage. */
export function followerGrowth(params: {
  total: number
  joinedInWindow: number
}): { joined: number; percent: number | null } {
  const before = params.total - params.joinedInWindow
  return {
    joined: params.joinedInWindow,
    percent: before > 0 ? Math.round((params.joinedInWindow / before) * 100) : null,
  }
}

export type FollowSortKey = 'recent' | 'name' | 'rating'

export interface SortableFollow {
  name: string
  rating: number
  followedAt: string
}

/** Client-side search + sort for the "my doctors & facilities" list. */
export function filterAndSortFollows<T extends SortableFollow>(
  items: T[],
  query: string,
  sort: FollowSortKey,
): T[] {
  const q = query.trim().toLowerCase()
  const filtered = q
    ? items.filter((item) => item.name.toLowerCase().includes(q))
    : [...items]
  switch (sort) {
    case 'name':
      return filtered.sort((a, b) => a.name.localeCompare(b.name))
    case 'rating':
      return filtered.sort((a, b) => b.rating - a.rating)
    case 'recent':
    default:
      return filtered.sort(
        (a, b) => new Date(b.followedAt).getTime() - new Date(a.followedAt).getTime(),
      )
  }
}

/** Next like counter value; never below zero. */
export function nextLikeCount(current: number, liked: boolean): number {
  return Math.max(0, current + (liked ? 1 : -1))
}
