// src/app/api/admin/doctors/route.ts
import { NextRequest } from 'next/server'
import { ApprovalStatus, Prisma, Role } from '@prisma/client'
import { requireAdminPermission, ADMIN_PERMISSION_KEYS } from '@/lib/admin/permissions'
import { prisma } from '@/lib/prisma'
import { ok, fromAppError, serverError } from '@/lib/api-response'

const ALLOWED_STATUSES = new Set<string>([
  ApprovalStatus.PENDING,
  ApprovalStatus.DOCUMENTS_REVIEW,
  ApprovalStatus.APPROVED,
  ApprovalStatus.REJECTED,
])

export async function GET(req: NextRequest) {
  try {
    const auth = await requireAdminPermission(ADMIN_PERMISSION_KEYS.canViewVerification)
    if (!auth.success) return fromAppError(auth.error)

    const statusParam = (req.nextUrl.searchParams.get('status') ?? 'DOCUMENTS_REVIEW').toUpperCase()
    const search = req.nextUrl.searchParams.get('search')?.trim() ?? ''
    const page = Math.max(1, Number(req.nextUrl.searchParams.get('page') ?? 1) || 1)
    const limit = Math.min(100, Math.max(1, Number(req.nextUrl.searchParams.get('limit') ?? 25) || 25))
    const skip = (page - 1) * limit

    const where: Prisma.DoctorProfileWhereInput = {
      deletedAt: null,
      user: { role: { not: Role.OWNER }, deletedAt: null },
    }

    if (statusParam === 'PENDING_ALL') {
      where.approvalStatus = { in: [ApprovalStatus.PENDING, ApprovalStatus.DOCUMENTS_REVIEW] }
    } else if (statusParam !== 'ALL' && ALLOWED_STATUSES.has(statusParam)) {
      where.approvalStatus = statusParam as ApprovalStatus
    }

    if (search) {
      where.OR = [
        { firstName: { contains: search, mode: 'insensitive' } },
        { lastName: { contains: search, mode: 'insensitive' } },
        { specialization: { contains: search, mode: 'insensitive' } },
        { licenseNumber: { contains: search, mode: 'insensitive' } },
        { city: { contains: search, mode: 'insensitive' } },
        { user: { email: { contains: search, mode: 'insensitive' } } },
        { user: { piUsername: { contains: search, mode: 'insensitive' } } },
      ]
    }

    const [doctors, total] = await Promise.all([
      prisma.doctorProfile.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          firstName: true,
          lastName: true,
          specialization: true,
          licenseNumber: true,
          licenseExpiryDate: true,
          approvalStatus: true,
          approvalNotes: true,
          city: true,
          country: true,
          phone: true,
          createdAt: true,
          user: { select: { email: true, piUsername: true, isActive: true } },
          credentials: { where: { deletedAt: null }, select: { id: true } },
          verificationSessions: {
            orderBy: { updatedAt: 'desc' },
            take: 1,
            select: {
              id: true,
              currentState: true,
              score: { select: { finalScore: true, riskLevel: true } },
            },
          },
        },
      }),
      prisma.doctorProfile.count({ where }),
    ])

    return ok(
      doctors.map((d) => ({
        id: d.id,
        fullName: `${d.firstName} ${d.lastName}`,
        specialization: d.specialization,
        licenseNumber: d.licenseNumber,
        licenseExpiryDate: d.licenseExpiryDate?.toISOString() ?? null,
        approvalStatus: d.approvalStatus,
        approvalNotes: d.approvalNotes,
        city: d.city,
        country: d.country,
        phone: d.phone,
        email: d.user.email,
        piUsername: d.user.piUsername,
        isActive: d.user.isActive,
        credentialsCount: d.credentials.length,
        sessionId: d.verificationSessions[0]?.id ?? null,
        sessionState: d.verificationSessions[0]?.currentState ?? null,
        finalScore:
          d.verificationSessions[0]?.score?.finalScore != null
            ? Number(d.verificationSessions[0].score.finalScore)
            : null,
        riskLevel: d.verificationSessions[0]?.score?.riskLevel ?? null,
        createdAt: d.createdAt.toISOString(),
      })),
      { total, page, limit },
    )
  } catch (err) {
    console.error('[GET /api/admin/doctors]', err)
    return serverError()
  }
}
