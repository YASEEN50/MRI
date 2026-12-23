// Server-side profile-follow service: state, toggle, lists, feed,
// insights and follower notifications. Follower identities are never
// returned to the followed profile — only aggregate counts.

import { ApprovalStatus, Prisma, PublicationStatus } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import {
  followNotificationDedupeKey,
  isSelfFollow,
  isWithinAvailabilityCooldown,
  shouldNotifyFollower,
  type AvailabilitySlotLike,
  type FollowNotificationKind,
  type FollowTargetType,
} from './rules'

export interface FollowState {
  following: boolean
  followerCount: number
  isSelf: boolean
  notificationsMuted: boolean
}

function targetWhere(targetType: FollowTargetType, targetId: string) {
  return targetType === 'DOCTOR' ? { doctorId: targetId } : { facilityId: targetId }
}

export async function resolveFollowTarget(targetType: FollowTargetType, targetId: string) {
  if (targetType === 'DOCTOR') {
    const doctor = await prisma.doctorProfile.findFirst({
      where: { id: targetId, deletedAt: null, approvalStatus: ApprovalStatus.APPROVED },
      select: { id: true, userId: true, firstName: true, lastName: true },
    })
    return doctor
      ? { id: doctor.id, ownerUserId: doctor.userId, name: `د. ${doctor.firstName} ${doctor.lastName}`.trim() }
      : null
  }
  const facility = await prisma.facilityProfile.findFirst({
    where: { id: targetId, deletedAt: null, approvalStatus: ApprovalStatus.APPROVED },
    select: { id: true, userId: true, name: true },
  })
  return facility ? { id: facility.id, ownerUserId: facility.userId, name: facility.name } : null
}

export async function getFollowState(params: {
  viewerUserId: string | null
  targetType: FollowTargetType
  targetId: string
  targetOwnerUserId?: string
}): Promise<FollowState> {
  const where = targetWhere(params.targetType, params.targetId)
  const [followerCount, mine] = await Promise.all([
    prisma.profileFollow.count({ where }),
    params.viewerUserId
      ? prisma.profileFollow.findFirst({
          where: { followerId: params.viewerUserId, ...where },
          select: { id: true, notificationsMuted: true },
        })
      : Promise.resolve(null),
  ])
  return {
    following: Boolean(mine),
    followerCount,
    isSelf: Boolean(
      params.viewerUserId &&
        params.targetOwnerUserId &&
        isSelfFollow(params.viewerUserId, params.targetOwnerUserId),
    ),
    notificationsMuted: mine?.notificationsMuted ?? false,
  }
}

/** Follow states for a page of cards, in two queries total. */
export async function getFollowStatesForCards(params: {
  viewerUserId: string | null
  targetType: FollowTargetType
  targetIds: string[]
}): Promise<Map<string, { following: boolean; followerCount: number }>> {
  const result = new Map<string, { following: boolean; followerCount: number }>()
  if (params.targetIds.length === 0) return result
  const idField = params.targetType === 'DOCTOR' ? 'doctorId' : 'facilityId'

  const counts = await prisma.profileFollow.groupBy({
    by: [idField],
    where: { [idField]: { in: params.targetIds } },
    _count: { _all: true },
  } as never)
  for (const row of counts as Array<Record<string, unknown>>) {
    const id = row[idField] as string
    const count = (row._count as { _all: number })._all
    result.set(id, { following: false, followerCount: count })
  }

  if (params.viewerUserId) {
    const mine = await prisma.profileFollow.findMany({
      where: { followerId: params.viewerUserId, [idField]: { in: params.targetIds } },
      select: { doctorId: true, facilityId: true },
    })
    for (const follow of mine) {
      const id = (params.targetType === 'DOCTOR' ? follow.doctorId : follow.facilityId) as string
      const entry = result.get(id) ?? { following: false, followerCount: 0 }
      entry.following = true
      result.set(id, entry)
    }
  }
  for (const id of params.targetIds) {
    if (!result.has(id)) result.set(id, { following: false, followerCount: 0 })
  }
  return result
}

export type ToggleFollowResult =
  | { ok: true; following: boolean; followerCount: number }
  | { ok: false; code: 'NOT_FOUND' | 'SELF_FOLLOW' }

export async function toggleFollow(params: {
  followerUserId: string
  targetType: FollowTargetType
  targetId: string
}): Promise<ToggleFollowResult> {
  const target = await resolveFollowTarget(params.targetType, params.targetId)
  if (!target) return { ok: false, code: 'NOT_FOUND' }
  if (isSelfFollow(params.followerUserId, target.ownerUserId)) {
    return { ok: false, code: 'SELF_FOLLOW' }
  }

  const where = targetWhere(params.targetType, params.targetId)
  const existing = await prisma.profileFollow.findFirst({
    where: { followerId: params.followerUserId, ...where },
    select: { id: true },
  })

  let following: boolean
  if (existing) {
    await prisma.profileFollow.delete({ where: { id: existing.id } })
    following = false
  } else {
    try {
      await prisma.profileFollow.create({
        data: {
          followerId: params.followerUserId,
          targetType: params.targetType,
          doctorId: params.targetType === 'DOCTOR' ? params.targetId : null,
          facilityId: params.targetType === 'FACILITY' ? params.targetId : null,
        },
      })
    } catch (err) {
      // Unique pair raced with a parallel request: already following.
      if (!(err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002')) throw err
    }
    following = true
  }

  const followerCount = await prisma.profileFollow.count({ where })
  return { ok: true, following, followerCount }
}

export async function setFollowMuted(params: {
  followerUserId: string
  targetType: FollowTargetType
  targetId: string
  muted: boolean
}): Promise<boolean> {
  const updated = await prisma.profileFollow.updateMany({
    where: {
      followerId: params.followerUserId,
      ...targetWhere(params.targetType, params.targetId),
    },
    data: { notificationsMuted: params.muted },
  })
  return updated.count > 0
}

export async function getFollowNotificationSettings(userId: string) {
  const settings = await prisma.followNotificationSettings.findUnique({ where: { userId } })
  return {
    mutedAll: settings?.mutedAll ?? false,
    notifyPublications: settings?.notifyPublications ?? true,
    notifyAvailability: settings?.notifyAvailability ?? true,
  }
}

export async function updateFollowNotificationSettings(
  userId: string,
  data: { mutedAll?: boolean; notifyPublications?: boolean; notifyAvailability?: boolean },
) {
  const settings = await prisma.followNotificationSettings.upsert({
    where: { userId },
    create: { userId, ...data },
    update: data,
  })
  return {
    mutedAll: settings.mutedAll,
    notifyPublications: settings.notifyPublications,
    notifyAvailability: settings.notifyAvailability,
  }
}

/** Aggregate-only insights for the followed doctor/facility dashboard. */
export async function getFollowerInsights(targetType: FollowTargetType, targetId: string) {
  const where = targetWhere(targetType, targetId)
  const now = Date.now()
  const day = 24 * 60 * 60 * 1000
  const [total, last7Days, last30Days] = await Promise.all([
    prisma.profileFollow.count({ where }),
    prisma.profileFollow.count({ where: { ...where, createdAt: { gte: new Date(now - 7 * day) } } }),
    prisma.profileFollow.count({ where: { ...where, createdAt: { gte: new Date(now - 30 * day) } } }),
  ])

  let publicationLikes = 0
  let publicationViews = 0
  let publications = 0
  if (targetType === 'DOCTOR') {
    const aggregate = await prisma.publication.aggregate({
      where: { doctorId: targetId, status: PublicationStatus.PUBLISHED, deletedAt: null },
      _sum: { likeCount: true, viewCount: true },
      _count: { _all: true },
    })
    publicationLikes = aggregate._sum.likeCount ?? 0
    publicationViews = aggregate._sum.viewCount ?? 0
    publications = aggregate._count._all
  }

  return { total, last7Days, last30Days, publications, publicationLikes, publicationViews }
}

interface NotifyFollowersParams {
  targetType: FollowTargetType
  targetId: string
  targetName: string
  kind: FollowNotificationKind
  /** Publication id for publications; target id for availability. */
  sourceId: string
  title: string
  body: string
  actionPath: string
}

/**
 * Notify followers of a doctor/facility, honoring global/per-kind/
 * per-target mutes, with dedupe (publications) and a 24h cooldown
 * (availability) so nobody is spammed.
 */
export async function notifyFollowers(params: NotifyFollowersParams): Promise<number> {
  const follows = await prisma.profileFollow.findMany({
    where: targetWhere(params.targetType, params.targetId),
    select: {
      followerId: true,
      notificationsMuted: true,
      follower: {
        select: {
          isActive: true,
          deletedAt: true,
          followNotificationSettings: {
            select: { mutedAll: true, notifyPublications: true, notifyAvailability: true },
          },
        },
      },
    },
  })

  const eligible = follows.filter(
    (follow) =>
      follow.follower.isActive &&
      !follow.follower.deletedAt &&
      shouldNotifyFollower({
        prefs: follow.follower.followNotificationSettings,
        targetMuted: follow.notificationsMuted,
        kind: params.kind,
      }),
  )
  if (eligible.length === 0) return 0

  const dedupeKey = followNotificationDedupeKey(params.kind, params.sourceId)
  const type = params.kind === 'publication' ? 'FOLLOW_PUBLICATION' : 'FOLLOW_AVAILABILITY'
  const eligibleIds = eligible.map((f) => f.followerId)

  // Dedupe / cooldown: look at recent notifications of this type for the
  // eligible followers and skip anyone already notified for this source
  // (publication) or within the cooldown window for this target.
  const since =
    params.kind === 'availability'
      ? new Date(Date.now() - 24 * 60 * 60 * 1000)
      : undefined
  const recent = await prisma.notification.findMany({
    where: {
      userId: { in: eligibleIds },
      type,
      ...(since ? { createdAt: { gte: since } } : {}),
    },
    select: { userId: true, data: true, createdAt: true },
  })

  const now = new Date()
  const alreadyNotified = new Set<string>()
  for (const notification of recent) {
    const data = notification.data as Record<string, unknown> | null
    if (!data) continue
    if (params.kind === 'publication' && data.dedupeKey === dedupeKey) {
      alreadyNotified.add(notification.userId)
    }
    if (
      params.kind === 'availability' &&
      data.targetId === params.targetId &&
      isWithinAvailabilityCooldown(notification.createdAt, now)
    ) {
      alreadyNotified.add(notification.userId)
    }
  }

  const recipients = eligibleIds.filter((id) => !alreadyNotified.has(id))
  if (recipients.length === 0) return 0

  await prisma.notification.createMany({
    data: recipients.map((userId) => ({
      userId,
      title: params.title,
      body: params.body,
      type,
      data: {
        dedupeKey,
        targetType: params.targetType,
        targetId: params.targetId,
        targetName: params.targetName,
        ...(params.kind === 'publication' ? { publicationId: params.sourceId } : {}),
        actionPath: params.actionPath,
      } as Prisma.InputJsonValue,
    })),
  })
  return recipients.length
}

export async function notifyFollowersOfPublication(params: {
  doctorId: string
  publicationId: string
  publicationTitle: string
}): Promise<void> {
  const doctor = await prisma.doctorProfile.findUnique({
    where: { id: params.doctorId },
    select: { firstName: true, lastName: true },
  })
  if (!doctor) return
  const name = `د. ${doctor.firstName} ${doctor.lastName}`.trim()

  // Followers of the doctor, plus followers of facilities the doctor
  // actively works at (facility followers see its doctors' posts).
  const facilityLinks = await prisma.doctorFacility.findMany({
    where: { doctorId: params.doctorId, isActive: true },
    select: { facilityId: true, facility: { select: { name: true } } },
  })

  await notifyFollowers({
    targetType: 'DOCTOR',
    targetId: params.doctorId,
    targetName: name,
    kind: 'publication',
    sourceId: params.publicationId,
    title: '📝 منشور جديد ممن تتابعه',
    body: `${name} نشر: «${params.publicationTitle.slice(0, 80)}»`,
    actionPath: `/publications/${params.publicationId}`,
  })

  for (const link of facilityLinks) {
    await notifyFollowers({
      targetType: 'FACILITY',
      targetId: link.facilityId,
      targetName: link.facility.name,
      kind: 'publication',
      sourceId: params.publicationId,
      title: '📝 منشور جديد ممن تتابعه',
      body: `${name} (${link.facility.name}) نشر: «${params.publicationTitle.slice(0, 80)}»`,
      actionPath: `/publications/${params.publicationId}`,
    })
  }
}

export async function notifyFollowersOfNewAvailability(params: {
  targetType: FollowTargetType
  targetId: string
  openedSlots: AvailabilitySlotLike[]
}): Promise<void> {
  if (params.openedSlots.length === 0) return
  const target = await resolveFollowTarget(params.targetType, params.targetId)
  if (!target) return
  await notifyFollowers({
    targetType: params.targetType,
    targetId: params.targetId,
    targetName: target.name,
    kind: 'availability',
    sourceId: params.targetId,
    title: '🗓️ مواعيد جديدة ممن تتابعه',
    body: `${target.name} فتح مواعيد حجز جديدة. احجز قبل امتلائها.`,
    actionPath:
      params.targetType === 'DOCTOR'
        ? `/doctors/${params.targetId}?book=true`
        : `/facilities/${params.targetId}`,
  })
}
