import { redirect } from 'next/navigation'
import { getServerSession } from 'next-auth'
import { PublicationStatus } from '@prisma/client'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { getFollowNotificationSettings } from '@/lib/follows/service'
import { publicationExcerpt } from '@/lib/publications/excerpt'
import FollowingClient, { type FeedItem, type FollowedProfile } from './FollowingClient'

export default async function ClientFollowingPage() {
  const session = await getServerSession(authOptions)
  const userId = session?.user?.id
  if (!userId) redirect('/login?callbackUrl=/dashboard/client/following')

  const follows = await prisma.profileFollow.findMany({
    where: { followerId: userId },
    orderBy: { createdAt: 'desc' },
    include: {
      doctor: {
        select: {
          id: true, firstName: true, lastName: true, specialization: true,
          city: true, avatarUrl: true, averageRating: true, totalReviews: true,
          approvalStatus: true, deletedAt: true,
          publications: {
            where: { status: PublicationStatus.PUBLISHED, deletedAt: null },
            orderBy: { publishedAt: 'desc' },
            take: 1,
            select: { id: true, title: true, publishedAt: true },
          },
          _count: { select: { followers: true } },
        },
      },
      facility: {
        select: {
          id: true, name: true, type: true, city: true, logoUrl: true,
          averageRating: true, totalReviews: true,
          approvalStatus: true, deletedAt: true,
          doctors: {
            where: { isActive: true },
            select: {
              doctor: {
                select: {
                  id: true, firstName: true, lastName: true,
                  publications: {
                    where: { status: PublicationStatus.PUBLISHED, deletedAt: null },
                    orderBy: { publishedAt: 'desc' },
                    take: 1,
                    select: { id: true, title: true, publishedAt: true },
                  },
                },
              },
            },
          },
          _count: { select: { followers: true } },
        },
      },
    },
  })

  const profiles: FollowedProfile[] = []
  const followedDoctorIds = new Set<string>()
  const facilityDoctorIds = new Map<string, string>() // doctorId -> facility name

  for (const follow of follows) {
    if (follow.targetType === 'DOCTOR' && follow.doctor && !follow.doctor.deletedAt) {
      const doctor = follow.doctor
      followedDoctorIds.add(doctor.id)
      const latest = doctor.publications[0]
      profiles.push({
        followId: follow.id,
        targetType: 'DOCTOR',
        targetId: doctor.id,
        name: `${doctor.firstName} ${doctor.lastName}`.trim(),
        subtitle: doctor.specialization,
        city: doctor.city,
        avatarUrl: doctor.avatarUrl,
        rating: Number(doctor.averageRating),
        totalReviews: doctor.totalReviews,
        followerCount: doctor._count.followers,
        followedAt: follow.createdAt.toISOString(),
        notificationsMuted: follow.notificationsMuted,
        latestPublication: latest
          ? { id: latest.id, title: latest.title, publishedAt: latest.publishedAt?.toISOString() ?? null }
          : null,
      })
    }
    if (follow.targetType === 'FACILITY' && follow.facility && !follow.facility.deletedAt) {
      const facility = follow.facility
      let latest: { id: string; title: string; publishedAt: Date | null } | null = null
      for (const link of facility.doctors) {
        if (!facilityDoctorIds.has(link.doctor.id)) {
          facilityDoctorIds.set(link.doctor.id, facility.name)
        }
        const pub = link.doctor.publications[0]
        if (pub && (!latest || (pub.publishedAt ?? 0) > (latest.publishedAt ?? 0))) {
          latest = pub
        }
      }
      profiles.push({
        followId: follow.id,
        targetType: 'FACILITY',
        targetId: facility.id,
        name: facility.name,
        subtitle: facility.type,
        city: facility.city,
        avatarUrl: facility.logoUrl,
        rating: Number(facility.averageRating),
        totalReviews: facility.totalReviews,
        followerCount: facility._count.followers,
        followedAt: follow.createdAt.toISOString(),
        notificationsMuted: follow.notificationsMuted,
        latestPublication: latest
          ? { id: latest.id, title: latest.title, publishedAt: latest.publishedAt?.toISOString() ?? null }
          : null,
      })
    }
  }

  const feedDoctorIds = [...new Set([...followedDoctorIds, ...facilityDoctorIds.keys()])]
  const [publications, settings] = await Promise.all([
    feedDoctorIds.length > 0
      ? prisma.publication.findMany({
          where: {
            doctorId: { in: feedDoctorIds },
            status: PublicationStatus.PUBLISHED,
            deletedAt: null,
          },
          orderBy: [{ publishedAt: 'desc' }, { createdAt: 'desc' }],
          take: 30,
          include: {
            doctor: {
              select: { id: true, firstName: true, lastName: true, specialization: true, avatarUrl: true },
            },
            likes: { where: { userId }, select: { id: true } },
          },
        })
      : Promise.resolve([]),
    getFollowNotificationSettings(userId),
  ])

  const feed: FeedItem[] = publications.map((pub) => ({
    id: pub.id,
    title: pub.title,
    excerpt: publicationExcerpt(pub.summary, pub.content),
    type: pub.type,
    coverUrl: pub.coverUrl,
    viewCount: pub.viewCount,
    likeCount: pub.likeCount,
    liked: pub.likes.length > 0,
    publishedAt: pub.publishedAt?.toISOString() ?? null,
    doctorId: pub.doctor.id,
    doctorName: `${pub.doctor.firstName} ${pub.doctor.lastName}`.trim(),
    doctorSpecialty: pub.doctor.specialization,
    viaFacilityName: followedDoctorIds.has(pub.doctor.id)
      ? null
      : (facilityDoctorIds.get(pub.doctor.id) ?? null),
  }))

  return <FollowingClient profiles={profiles} feed={feed} initialSettings={settings} />
}
