// src/app/api/admin/stats/route.ts
import { NextRequest } from 'next/server'
import { Role } from '@prisma/client'
import { requirePrivilegedAuth } from '@/infrastructure/auth/providers/role-guard'
import { hasAdminPermission, ADMIN_PERMISSION_KEYS } from '@/lib/admin/permissions'
import { ok, fromAppError, serverError } from '@/lib/api-response'
import { prisma } from '@/lib/prisma'

export async function GET(_req: NextRequest) {
  try {
    const auth = await requirePrivilegedAuth()
    if (!auth.success) return fromAppError(auth.error)

    const canViewRevenue = await hasAdminPermission(
      auth.context.userId,
      auth.context.role,
      ADMIN_PERMISSION_KEYS.canViewAnalytics,
    )

    const nonPreviewUserWhere = {
      role: { not: Role.OWNER },
      deletedAt: null,
    }

    const [
      totalUsers,
      totalClients,
      totalAdmins,
      suspendedUsers,
      totalDoctors,
      totalFacilities,
      pendingDoctors,
      pendingFacilities,
      pendingPublications,
      pendingAds,
      pendingReports,
      openTickets,
      pendingWithdrawals,
      pendingRefunds,
      suspiciousDocs,
      myOpenTasks,
      totalAppointments,
      completedAppointments,
      totalReviews,
      platformRevenue,
    ] = await Promise.all([
      prisma.user.count({ where: { deletedAt: null } }),
      prisma.user.count({ where: { role: Role.CLIENT, deletedAt: null } }),
      prisma.user.count({ where: { role: Role.ADMIN, deletedAt: null } }),
      prisma.user.count({ where: { deletedAt: null, isActive: false, role: { not: Role.OWNER } } }),
      prisma.doctorProfile.count({
        where: { deletedAt: null, user: nonPreviewUserWhere },
      }),
      prisma.facilityProfile.count({
        where: { deletedAt: null, user: nonPreviewUserWhere },
      }),
      prisma.doctorProfile.count({
        where: {
          approvalStatus: { in: ['PENDING', 'DOCUMENTS_REVIEW'] },
          deletedAt: null,
          user: nonPreviewUserWhere,
        },
      }),
      prisma.facilityProfile.count({
        where: {
          approvalStatus: { in: ['PENDING', 'DOCUMENTS_REVIEW'] },
          deletedAt: null,
          user: nonPreviewUserWhere,
        },
      }),
      prisma.publication.count({
        where: { status: 'PENDING_REVIEW', deletedAt: null },
      }),
      prisma.paidAdvertisement.count({
        where: { status: 'PENDING_REVIEW' },
      }),
      prisma.contentReport.count({
        where: { status: 'PENDING' },
      }),
      prisma.supportTicket.count({
        where: { status: { in: ['OPEN', 'WAITING_SUPPORT'] } },
      }),
      prisma.withdrawalRequest.count({
        where: { status: { in: ['PENDING', 'PROCESSING'] } },
      }),
      prisma.transaction.count({
        where: { type: 'REFUND', status: 'PENDING' },
      }),
      prisma.verificationDocument.count({
        where: { forensicsScore: { gte: 40 } },
      }),
      prisma.adminTask.count({
        where: {
          assignedTo: auth.context.userId,
          status: { in: ['PENDING', 'IN_PROGRESS'] },
        },
      }),
      prisma.appointment.count({ where: { deletedAt: null } }),
      prisma.appointment.count({ where: { status: 'COMPLETED', deletedAt: null } }),
      prisma.review.count({ where: { deletedAt: null } }),
      canViewRevenue
        ? prisma.transaction.aggregate({
            where: { status: 'COMPLETED' },
            _sum: { platformFee: true },
          })
        : Promise.resolve(null),
    ])

    return ok({
      totalUsers,
      totalDoctors,
      totalClients,
      totalFacilities,
      totalAdmins,
      suspendedUsers,
      pendingDoctors,
      pendingFacilities,
      pendingPublications,
      pendingAds,
      pendingReports,
      openTickets,
      pendingWithdrawals,
      pendingRefunds,
      suspiciousDocs,
      myOpenTasks,
      totalAppointments,
      completedAppointments,
      totalReviews,
      platformRevenue:
        platformRevenue != null ? Number(platformRevenue._sum.platformFee ?? 0) : null,
    })
  } catch (err) {
    console.error('[GET /api/admin/stats]', err)
    return serverError()
  }
}
