import { prisma } from '@/lib/prisma'
import { ok, fromAppError, serverError } from '@/lib/api-response'
import { requireFacilityProfile } from '@/lib/facility/require-facility-profile'

export async function GET() {
  try {
    const auth = await requireFacilityProfile()
    if (!auth.success) return fromAppError(auth.error)

    const [facility, reviews] = await Promise.all([
      prisma.facilityProfile.findUnique({
        where: { id: auth.facilityId },
        select: { averageRating: true, totalReviews: true },
      }),
      prisma.review.findMany({
        where: { facilityId: auth.facilityId, isVisible: true, deletedAt: null },
        orderBy: { createdAt: 'desc' },
        take: 50,
        include: {
          client: {
            select: {
              piUsername: true,
              clientProfile: { select: { firstName: true, lastName: true } },
            },
          },
          doctor: {
            select: { firstName: true, lastName: true },
          },
        },
      }),
    ])

    return ok({
      averageRating: Number(facility?.averageRating ?? 0),
      totalReviews: facility?.totalReviews ?? 0,
      reviews: reviews.map((r) => ({
        id: r.id,
        rating: r.rating,
        comment: r.comment,
        createdAt: r.createdAt.toISOString(),
        clientName: r.client.clientProfile
          ? `${r.client.clientProfile.firstName} ${r.client.clientProfile.lastName}`
          : r.client.piUsername
            ? `@${r.client.piUsername}`
            : 'Patient',
        doctorName: r.doctor ? `د. ${r.doctor.firstName} ${r.doctor.lastName}` : null,
      })),
    })
  } catch (err) {
    console.error('[GET /api/facility/reviews]', err)
    return serverError()
  }
}
