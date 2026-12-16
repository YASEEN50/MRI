// src/app/api/admin/doctors/pending/route.ts
import { NextRequest } from 'next/server'
import { Role, ApprovalStatus } from '@prisma/client'
import { requireAdminPermission, ADMIN_PERMISSION_KEYS } from '@/lib/admin/permissions'
import { prisma } from '@/lib/prisma'
import { ok, fromAppError, serverError } from '@/lib/api-response'

export async function GET(req: NextRequest) {
  try {
    const auth = await requireAdminPermission(ADMIN_PERMISSION_KEYS.canViewVerification)
    if (!auth.success) return fromAppError(auth.error)

    const page  = Number(req.nextUrl.searchParams.get('page')  ?? 1)
    const limit = Number(req.nextUrl.searchParams.get('limit') ?? 20)
    const skip  = (page - 1) * limit

    const pendingDoctorWhere = {
      approvalStatus: { in: [ApprovalStatus.PENDING, ApprovalStatus.DOCUMENTS_REVIEW] as ApprovalStatus[] },
      deletedAt: null,
    }

    const [doctors, total] = await Promise.all([
      prisma.doctorProfile.findMany({
        where: pendingDoctorWhere,
        skip,
        take: limit,
        orderBy: { createdAt: 'asc' },
        select: {
          id: true,
          firstName: true,
          lastName: true,
          specialization: true,
          licenseNumber: true,
          approvalStatus: true,
          city: true,
          phone: true,
          createdAt: true,
          user: { select: { email: true } },
          credentials: { select: { id: true } },
          verificationSessions: {
            orderBy: { updatedAt: 'desc' },
            take: 1,
            select: {
              id: true,
              currentState: true,
              score: {
                select: { finalScore: true, riskLevel: true, ocrConfidence: true, faceMatchScore: true },
              },
              _count: {
                select: { fraudChecks: { where: { isFlagged: true, isResolved: false } } },
              },
            },
          },
        },
      }),
      prisma.doctorProfile.count({ where: pendingDoctorWhere }),
    ])

    return ok(
      doctors.map((d: any) => ({
        id: d.id,
        fullName: `${d.firstName} ${d.lastName}`,
        specialization: d.specialization,
        licenseNumber: d.licenseNumber,
        approvalStatus: d.approvalStatus,
        city: d.city,
        phone: d.phone,
        email: d.user.email,
        credentialsCount: d.credentials?.length ?? 0,
        sessionId: d.verificationSessions?.[0]?.id ?? null,
        sessionState: d.verificationSessions?.[0]?.currentState ?? null,
        finalScore: d.verificationSessions?.[0]?.score?.finalScore != null
          ? Number(d.verificationSessions[0].score.finalScore)
          : null,
        riskLevel: d.verificationSessions?.[0]?.score?.riskLevel ?? null,
        ocrConfidence: d.verificationSessions?.[0]?.score?.ocrConfidence != null
          ? Number(d.verificationSessions[0].score.ocrConfidence)
          : null,
        faceMatchScore: d.verificationSessions?.[0]?.score?.faceMatchScore != null
          ? Number(d.verificationSessions[0].score.faceMatchScore)
          : null,
        fraudFlagsCount: d.verificationSessions?.[0]?._count?.fraudChecks ?? 0,
        createdAt: d.createdAt,
      })),
      { total, page, limit }
    )
  } catch (err) {
    console.error('[GET /api/admin/doctors/pending]', err)
    return serverError()
  }
}
