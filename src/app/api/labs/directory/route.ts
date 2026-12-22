import { NextRequest } from 'next/server'
import { ApprovalStatus, FacilityType, Prisma, Role } from '@prisma/client'
import { requireAuth } from '@/infrastructure/auth/providers/role-guard'
import { prisma } from '@/lib/prisma'
import { fromAppError, ok, serverError } from '@/lib/api-response'
import { DIAGNOSTIC_FACILITY_TYPES } from '@/lib/labs/orders'

export const runtime = 'nodejs'

export async function GET(req: NextRequest) {
  try {
    const auth = await requireAuth({
      roles: [Role.DOCTOR, Role.CLIENT, Role.FACILITY, Role.ADMIN, Role.OWNER],
    })
    if (!auth.success) return fromAppError(auth.error)

    const sp = req.nextUrl.searchParams
    const country = sp.get('country')?.trim().toUpperCase() || ''
    const city = sp.get('city')?.trim() || ''
    const q = sp.get('q')?.trim() || ''
    const typeParam = sp.get('type')?.trim().toUpperCase() || ''
    const partnersOnly = sp.get('partnersOnly') === 'true'
    const countriesOnly = sp.get('countriesOnly') === 'true'

    const allowedTypes = DIAGNOSTIC_FACILITY_TYPES as readonly string[]
    const typeFilter = allowedTypes.includes(typeParam)
      ? { type: typeParam as FacilityType }
      : { type: { in: [...DIAGNOSTIC_FACILITY_TYPES] } }

    if (countriesOnly) {
      const grouped = await prisma.facilityProfile.groupBy({
        by: ['country'],
        where: {
          deletedAt: null,
          approvalStatus: ApprovalStatus.APPROVED,
          ...typeFilter,
        },
        _count: { _all: true },
      })
      const countries = grouped
        .map((g) => ({ code: g.country.toUpperCase(), count: g._count._all }))
        .sort((a, b) => b.count - a.count || a.code.localeCompare(b.code))
      return ok(countries)
    }

    let partnerIds = new Set<string>()
    if (auth.context.role === Role.DOCTOR) {
      const doctor = await prisma.doctorProfile.findUnique({
        where: { userId: auth.context.userId },
        select: { id: true },
      })
      if (doctor) {
        const partners = await prisma.labPartner.findMany({
          where: { doctorId: doctor.id },
          select: { labFacilityId: true },
        })
        partnerIds = new Set(partners.map((p) => p.labFacilityId))
      }
    }

    if (partnersOnly && partnerIds.size === 0) {
      return ok([])
    }

    const where: Prisma.FacilityProfileWhereInput = {
      deletedAt: null,
      approvalStatus: ApprovalStatus.APPROVED,
      ...typeFilter,
      ...(country ? { country } : {}),
      ...(city ? { city: { contains: city, mode: 'insensitive' } } : {}),
      ...(q
        ? {
            OR: [
              { name: { contains: q, mode: 'insensitive' } },
              { city: { contains: q, mode: 'insensitive' } },
              { address: { contains: q, mode: 'insensitive' } },
            ],
          }
        : {}),
      ...(partnersOnly ? { id: { in: [...partnerIds] } } : {}),
    }

    const facilities = await prisma.facilityProfile.findMany({
      where,
      take: 60,
      orderBy: [{ name: 'asc' }],
      select: {
        id: true,
        name: true,
        type: true,
        country: true,
        city: true,
        address: true,
        phone: true,
        licenseNumber: true,
        averageRating: true,
        totalReviews: true,
      },
    })

    const rows = facilities
      .map((f) => ({
        ...f,
        averageRating: Number(f.averageRating),
        isPartner: partnerIds.has(f.id),
      }))
      .sort((a, b) => {
        if (a.isPartner !== b.isPartner) return a.isPartner ? -1 : 1
        if (a.type !== b.type) {
          if (a.type === FacilityType.LABORATORY) return -1
          if (b.type === FacilityType.LABORATORY) return 1
        }
        return a.name.localeCompare(b.name)
      })

    return ok(rows)
  } catch (err) {
    console.error('[GET /api/labs/directory]', err)
    return serverError()
  }
}
