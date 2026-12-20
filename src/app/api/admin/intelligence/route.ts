// src/app/api/admin/intelligence/route.ts
// جلب بيانات IP/Device intelligence للأدمن

import { NextRequest }   from 'next/server'
import { requireAdminPermission, ADMIN_PERMISSION_KEYS } from '@/lib/admin/permissions'
import { prisma } from '@/lib/prisma'
import { ok, fromAppError, serverError, fail } from '@/lib/api-response'
import { Role }          from '@prisma/client'

export async function GET(req: NextRequest) {
  try {
    const auth = await requireAdminPermission(ADMIN_PERMISSION_KEYS.canViewAnalytics)
    if (!auth.success) return fromAppError(auth.error)

    const view = req.nextUrl.searchParams.get('view') ?? 'overview'

    if (view === 'ips') {
      const ips = await prisma.iPReputation.findMany({
        where:   { riskLevel: { in: ['HIGH', 'MEDIUM'] } },
        orderBy: [{ riskLevel: 'asc' }, { requestCount: 'desc' }],
        take:    50,
        select: {
          id: true, ipAddress: true, requestCount: true,
          failedAttempts: true, riskLevel: true, isBanned: true,
          banReason: true, lastSeenAt: true,
        },
      })
      return ok(ips)
    }

    if (view === 'devices') {
      const devices = await prisma.deviceFingerprint.findMany({
        where:   { riskLevel: { in: ['HIGH', 'MEDIUM'] } },
        orderBy: [{ linkedUsersCount: 'desc' }, { totalAttempts: 'desc' }],
        take:    50,
        select: {
          id: true, deviceId: true, riskLevel: true,
          linkedUsersCount: true, totalAttempts: true,
          failedAttempts: true, firstSeenAt: true, lastSeenAt: true,
        },
      })
      return ok(devices)
    }

    // Overview — إحصائيات عامة
    const [totalIPs, bannedIPs, highRiskIPs, totalDevices, sharedDevices,
           openEvents, criticalEvents] = await Promise.all([
      prisma.iPReputation.count(),
      prisma.iPReputation.count({ where: { isBanned: true } }),
      prisma.iPReputation.count({ where: { riskLevel: 'HIGH' } }),
      prisma.deviceFingerprint.count(),
      prisma.deviceFingerprint.count({ where: { linkedUsersCount: { gt: 3 } } }),
      prisma.fraudEvent.count({ where: { resolved: false } }),
      prisma.fraudEvent.count({ where: { resolved: false, severity: 'CRITICAL' } }),
    ])

    return ok({
      ips:     { total: totalIPs,     banned: bannedIPs,    highRisk: highRiskIPs },
      devices: { total: totalDevices, shared: sharedDevices },
      events:  { open: openEvents,    critical: criticalEvents },
    })

  } catch (err) {
    console.error('[GET /api/admin/intelligence]', err)
    return serverError()
  }
}

// PATCH — حظر IP
export async function PATCH(req: NextRequest) {
  try {
    const auth = await requireAdminPermission(ADMIN_PERMISSION_KEYS.canViewAnalytics)
    if (!auth.success) return fromAppError(auth.error)

    const { action, ipAddress, reason } = await req.json()

    if (action === 'ban_ip' && ipAddress) {
      const { banIP } = await import('@/lib/fraud-intelligence')
      await banIP(ipAddress, reason ?? 'حظر يدوي من الأدمن')
      return ok({ message: `تم حظر IP: ${ipAddress}` })
    }

    return fail('action غير معروف', { code: 'BAD_REQUEST', status: 400 })
  } catch (err) {
    console.error('[PATCH /api/admin/intelligence]', err)
    return serverError()
  }
}
