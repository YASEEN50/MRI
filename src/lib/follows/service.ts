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
  return targetType === 'DOCTOR'
    ? { targetType, doctorId: targetId }
    : { targetType, facilityId: targetId }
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
  let ownerUserId = params.targetOwnerUserId
  if (params.viewerUserId && !ownerUserId) {
    const target = await resolveFollowTarget(params.targetType, params.targetId)
    ownerUserId = target?.ownerUserId
  }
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
      params.viewerUserId && ownerUserId && isSelfFollow(params.viewerUserId, ownerUserId),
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

  const result = await prisma.$transaction(async (tx) => {
    const existing = await tx.profileFollow.findFirst({
      where: { followerId: params.followerUserId, ...where },
      select: { id: true },
    })

    let following: boolean
    if (existing) {
      // deleteMany avoids P2025 if a concurrent request already deleted it.
      await tx.profileFollow.deleteMany({
        where: { id: existing.id, followerId: params.followerUserId },
      })
      following = false
    } else {
      try {
        await tx.profileFollow.create({
          data: {
            followerId: params.followerUserId,
            targetType: params.targetType,
            doctorId: params.targetType === 'DOCTOR' ? params.targetId : null,
            facilityId: params.targetType === 'FACILITY' ? params.targetId : null,
          },
        })
      } catch (err) {
        // Unique pair raced with a parallel request: already following.
        if (!(err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002')) {
          throw err
        }
      }
      following = true
    }

    const followerCount = await tx.profileFollow.count({ where })
    return { following, followerCount }
  })

  return { ok: true, ...result }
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
  // Facility engagement aggregates its active doctors' publications.
  const doctorIds =
    targetType === 'DOCTOR'
      ? [targetId]
      : (
          await prisma.doctorFacility.findMany({
            where: { facilityId: targetId, isActive: true },
            select: { doctorId: true },
          })
        ).map((link) => link.doctorId)
  if (doctorIds.length > 0) {
    const aggregate = await prisma.publication.aggregate({
      where: {
        doctorId: { in: doctorIds },
        status: PublicationStatus.PUBLISHED,
        deletedAt: null,
      },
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

  const eligibleIds = follows
    .filter(
      (follow) =>
        follow.follower.isActive &&
        !follow.follower.deletedAt &&
        shouldNotifyFollower({
          prefs: follow.follower.followNotificationSettings,
          targetMuted: follow.notificationsMuted,
          kind: params.kind,
        }),
    )
    .map((f) => f.followerId)
  if (eligibleIds.length === 0) return 0

  const dedupeKey = followNotificationDedupeKey(params.kind, params.sourceId, params.targetType)
  const type = params.kind === 'publication' ? 'FOLLOW_PUBLICATION' : 'FOLLOW_AVAILABILITY'
  const lockKey =
    params.kind === 'publication'
      ? `follow:publication:${params.sourceId}`
      : `follow:availability:${params.targetType}:${params.targetId}`

  return prisma.$transaction(async (tx) => {
    // Serialize concurrent fan-outs for the same source/target so the
    // dedupe check and the insert cannot race into duplicates.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`

    const now = new Date()
    const since =
      params.kind === 'availability' ? new Date(now.getTime() - 24 * 60 * 60 * 1000) : undefined
    const alreadyNotified = new Set<string>()

    for (let i = 0; i < eligibleIds.length; i += NOTIFICATION_BATCH_SIZE) {
      const chunk = eligibleIds.slice(i, i + NOTIFICATION_BATCH_SIZE)
      const recent = await tx.notification.findMany({
        where: {
          userId: { in: chunk },
          type,
          ...(since ? { createdAt: { gte: since } } : {}),
          ...(params.kind === 'publication'
            ? { data: { path: ['dedupeKey'], equals: dedupeKey } }
            : {
                AND: [
                  { data: { path: ['targetType'], equals: params.targetType } },
                  { data: { path: ['targetId'], equals: params.targetId } },
                ],
              }),
        },
        select: { userId: true, createdAt: true },
      })
      for (const notification of recent) {
        if (
          params.kind === 'publication' ||
          isWithinAvailabilityCooldown(notification.createdAt, now)
        ) {
          alreadyNotified.add(notification.userId)
        }
      }
    }

    const recipients = eligibleIds.filter((id) => !alreadyNotified.has(id))
    if (recipients.length === 0) return 0

    for (let i = 0; i < recipients.length; i += NOTIFICATION_BATCH_SIZE) {
      const chunk = recipients.slice(i, i + NOTIFICATION_BATCH_SIZE)
      await tx.notification.createMany({
        data: chunk.map((userId) => ({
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
    }
    return recipients.length
  })
}

const NOTIFICATION_BATCH_SIZE = 500

export async function notifyFollowersOfPublication(params: {
  doctorId: string
  publicationId: string
  publicationTitle: string
}): Promise<void> {
  const doctor = await resolveFollowTarget('DOCTOR', params.doctorId)
  if (!doctor) return
  const name = doctor.name

  // Followers of the doctor, plus followers of approved facilities the
  // doctor actively works at (facility followers see its doctors' posts).
  const facilityLinks = await prisma.doctorFacility.findMany({
    where: {
      doctorId: params.doctorId,
      isActive: true,
      facility: { deletedAt: null, approvalStatus: ApprovalStatus.APPROVED },
    },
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

/**
 * Race-safe publication like toggle backed by the PublicationLike unique
 * pair. The counter is recounted inside the transaction so it stays
 * exact under concurrent requests.
 */
export async function togglePublicationLike(params: {
  userId: string
  publicationId: string
}): Promise<
  { ok: true; liked: boolean; likeCount: number } | { ok: false; code: 'NOT_FOUND' }
> {
  const publication = await prisma.publication.findFirst({
    where: { id: params.publicationId, status: PublicationStatus.PUBLISHED, deletedAt: null },
    select: { id: true },
  })
  if (!publication) return { ok: false, code: 'NOT_FOUND' }

  return prisma.$transaction(async (tx) => {
    const existing = await tx.publicationLike.findUnique({
      where: {
        userId_publicationId: { userId: params.userId, publicationId: params.publicationId },
      },
      select: { id: true },
    })

    let liked: boolean
    if (existing) {
      await tx.publicationLike.deleteMany({
        where: { userId: params.userId, publicationId: params.publicationId },
      })
      liked = false
    } else {
      try {
        await tx.publicationLike.create({
          data: { userId: params.userId, publicationId: params.publicationId },
        })
      } catch (err) {
        if (!(err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002')) {
          throw err
        }
      }
      liked = true
    }

    const likeCount = await tx.publicationLike.count({
      where: { publicationId: params.publicationId },
    })
    await tx.publication.update({
      where: { id: params.publicationId },
      data: { likeCount },
    })
    return { ok: true as const, liked, likeCount }
  })
}
