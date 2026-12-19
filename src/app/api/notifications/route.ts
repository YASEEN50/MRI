import { NextRequest } from 'next/server'
import { requireAuth } from '@/infrastructure/auth/providers/role-guard'
import { ok, fromAppError, serverError } from '@/lib/api-response'
import { prisma } from '@/lib/prisma'
import { parsePagination } from '@/lib/api-pagination'

export async function GET(req: NextRequest) {
  try {
    const auth = await requireAuth()
    if (!auth.success) return fromAppError(auth.error)

    const { limit } = parsePagination(req.nextUrl.searchParams)
    const sinceRaw = req.nextUrl.searchParams.get('since')
    const since = sinceRaw ? new Date(sinceRaw) : null

    const [notifications, unreadCount] = await Promise.all([
      prisma.notification.findMany({
        where: {
          userId: auth.context.userId,
          ...(since && !Number.isNaN(since.getTime()) ? { createdAt: { gt: since } } : {}),
        },
        orderBy: { createdAt: 'desc' },
        take: limit,
      }),
      prisma.notification.count({
        where: { userId: auth.context.userId, isRead: false },
      }),
    ])

    const latestAt =
      notifications.length > 0
        ? notifications.reduce((a, b) => (a.createdAt > b.createdAt ? a : b)).createdAt.toISOString()
        : since?.toISOString() ?? null

    return ok(notifications, { total: notifications.length, unreadCount, latestAt })
  } catch (err) {
    console.error('[GET /api/notifications]', err)
    return serverError()
  }
}

export async function PATCH(_req: NextRequest) {
  try {
    const auth = await requireAuth()
    if (!auth.success) return fromAppError(auth.error)

    await prisma.notification.updateMany({
      where: { userId: auth.context.userId, isRead: false },
      data: { isRead: true, readAt: new Date() },
    })

    return ok({ message: 'Notifications updated' })
  } catch (err) {
    console.error('[PATCH /api/notifications]', err)
    return serverError()
  }
}
