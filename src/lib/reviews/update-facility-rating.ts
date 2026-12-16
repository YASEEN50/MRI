import { prisma } from '@/lib/prisma'

export async function refreshFacilityRatingStats(facilityId: string) {
  const stats = await prisma.review.aggregate({
    where: { facilityId, isVisible: true, deletedAt: null },
    _avg: { rating: true },
    _count: { rating: true },
  })

  await prisma.facilityProfile.update({
    where: { id: facilityId },
    data: {
      averageRating: stats._avg.rating ?? 0,
      totalReviews: stats._count.rating,
    },
  })
}
