// src/app/api/admin/facilities/route.ts
import { NextRequest } from 'next/server'
import { ApprovalStatus, FacilityType, Prisma, Role } from '@prisma/client'
import { requireAdminPermission, ADMIN_PERMISSION_KEYS } from '@/lib/admin/permissions'
import { prisma } from '@/lib/prisma'
import { ok, fromAppError, serverError } from '@/lib/api-response'
import { resolveStoredDocUrl } from '@/lib/storage/local-file-url'

const ALLOWED_STATUSES = new Set<string>([
  ApprovalStatus.PENDING,
  ApprovalStatus.DOCUMENTS_REVIEW,
  ApprovalStatus.APPROVED,
  ApprovalStatus.REJECTED,
])

const ALLOWED_TYPES = new Set<string>(Object.values(FacilityType))

export async function GET(req: NextRequest) {
  try {
    const auth = await requireAdminPermission(ADMIN_PERMISSION_KEYS.canViewVerification)
    if (!auth.success) return fromAppError(auth.error)

    const statusParam = (req.nextUrl.searchParams.get('status') ?? 'ALL').toUpperCase()
    const typeParam = (req.nextUrl.searchParams.get('type') ?? '').toUpperCase()
    const search = req.nextUrl.searchParams.get('search')?.trim() ?? ''
    const page = Math.max(1, Number(req.nextUrl.searchParams.get('page') ?? 1) || 1)
    const limit = Math.min(100, Math.max(1, Number(req.nextUrl.searchParams.get('limit') ?? 25) || 25))
    const skip = (page - 1) * limit

    const where: Prisma.FacilityProfileWhereInput = {
      deletedAt: null,
      user: { role: { not: Role.OWNER }, deletedAt: null },
    }

    if (statusParam === 'PENDING_ALL') {
      where.approvalStatus = { in: [ApprovalStatus.PENDING, ApprovalStatus.DOCUMENTS_REVIEW] }
    } else if (statusParam !== 'ALL' && ALLOWED_STATUSES.has(statusParam)) {
      where.approvalStatus = statusParam as ApprovalStatus
    }

    if (typeParam && ALLOWED_TYPES.has(typeParam)) {
      where.type = typeParam as FacilityType
    }

    if (search) {
      where.OR = [
        { name: { contains: search, mode: 'insensitive' } },
        { licenseNumber: { contains: search, mode: 'insensitive' } },
        { city: { contains: search, mode: 'insensitive' } },
        { email: { contains: search, mode: 'insensitive' } },
        { user: { email: { contains: search, mode: 'insensitive' } } },
        { user: { piUsername: { contains: search, mode: 'insensitive' } } },
      ]
    }

    const [facilities, total] = await Promise.all([
      prisma.facilityProfile.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          name: true,
          type: true,
          licenseNumber: true,
          licenseExpiryDate: true,
          approvalStatus: true,
          approvalNotes: true,
          city: true,
          country: true,
          phone: true,
          email: true,
          licenseDocUrl: true,
          ownershipDocUrl: true,
          createdAt: true,
          user: { select: { email: true, piUsername: true, isActive: true } },
          _count: { select: { doctors: { where: { isActive: true } } } },
        },
      }),
      prisma.facilityProfile.count({ where }),
    ])

    return ok(
      facilities.map((f) => ({
        id: f.id,
        name: f.name,
        type: f.type,
        licenseNumber: f.licenseNumber,
        licenseExpiryDate: f.licenseExpiryDate?.toISOString() ?? null,
        approvalStatus: f.approvalStatus,
        approvalNotes: f.approvalNotes,
        city: f.city,
        country: f.country,
        phone: f.phone,
        email: f.email ?? f.user.email,
        piUsername: f.user.piUsername,
        isActive: f.user.isActive,
        doctorsCount: f._count.doctors,
        hasOwnershipDoc: Boolean(resolveStoredDocUrl(f.ownershipDocUrl)),
        hasLicenseDoc: Boolean(resolveStoredDocUrl(f.licenseDocUrl)),
        createdAt: f.createdAt.toISOString(),
      })),
      { total, page, limit },
    )
  } catch (err) {
    console.error('[GET /api/admin/facilities]', err)
    return serverError()
  }
}
