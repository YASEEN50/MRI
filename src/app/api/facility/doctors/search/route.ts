import { NextRequest } from 'next/server'
import { ApprovalStatus } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { ok, fromAppError, serverError } from '@/lib/api-response'
import { requireFacilityProfile } from '@/lib/facility/require-facility-profile'
import { buildDoctorTextSearch } from '@/lib/doctors/search-text'

export async function GET(req: NextRequest) {
  try {
    const auth = await requireFacilityProfile()
    if (!auth.success) return fromAppError(auth.error)

    const q = (req.nextUrl.searchParams.get('q') ?? '').trim()
    const linked = await prisma.doctorFacility.findMany({
      where: { facilityId: auth.facilityId },
      select: { doctorId: true },
    })
    const linkedIds = new Set(linked.map((r) => r.doctorId))

    const doctors = await prisma.doctorProfile.findMany({
      where: {
        deletedAt: null,
        approvalStatus: ApprovalStatus.APPROVED,
        user: { isActive: true },
        ...(q ? buildDoctorTextSearch(q) : {}),
      },
      take: 20,
      orderBy: [{ averageRating: 'desc' }, { totalReviews: 'desc' }],
      select: {
        id: true,
        firstName: true,
        lastName: true,
        specialization: true,
        city: true,
        avatarUrl: true,
        averageRating: true,
        yearsOfExperience: true,
      },
    })

    return ok(
      doctors.map((d) => ({
        id: d.id,
        fullName: `${d.firstName} ${d.lastName}`,
        firstName: d.firstName,
        lastName: d.lastName,
        specialization: d.specialization,
        city: d.city,
        avatarUrl: d.avatarUrl,
        averageRating: Number(d.averageRating),
        yearsOfExperience: d.yearsOfExperience,
        isAlreadyLinked: linkedIds.has(d.id),
      })),
    )
  } catch (err) {
    console.error('[GET /api/facility/doctors/search]', err)
    return serverError()
  }
}
