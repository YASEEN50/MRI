import { NextRequest } from 'next/server'
import { requireAuth } from '@/infrastructure/auth/providers/role-guard'
import { ok, fromAppError, serverError } from '@/lib/api-response'
import { prisma } from '@/lib/prisma'
import { parsePagination } from '@/lib/api-pagination'

export async function GET(req: NextRequest) {
  try {
    const auth = await requireAuth()
    if (!auth.success) return fromAppError(auth.error)

    const { page, limit, skip } = parsePagination(req.nextUrl.searchParams)
    const sinceRaw = req.nextUrl.searchParams.get('since')
    const since = sinceRaw ? new Date(sinceRaw) : null
    const unreadOnlyRaw = req.nextUrl.searchParams.get('unread')
    const unreadOnly = unreadOnlyRaw === '1' || unreadOnlyRaw === 'true'

    const where = {
      userId: auth.context.userId,
      ...(unreadOnly ? { isRead: false } : {}),
      ...(since && !Number.isNaN(since.getTime()) ? { createdAt: { gt: since } } : {}),
    }

    const [notifications, total, unreadCount] = await Promise.all([
      prisma.notification.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
      prisma.notification.count({ where }),
      prisma.notification.count({
        where: { userId: auth.context.userId, isRead: false },
      }),
    ])

    const latestAt =
      notifications.length > 0
        ? notifications.reduce((a, b) => (a.createdAt > b.createdAt ? a : b)).createdAt.toISOString()
        : since?.toISOString() ?? null

    return ok(notifications, {
      total,
      unreadCount,
      page,
      limit,
      hasMore: skip + notifications.length < total,
      latestAt,
    })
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

export async function DELETE(_req: NextRequest) {
  try {
    const auth = await requireAuth()
    if (!auth.success) return fromAppError(auth.error)

    const result = await prisma.notification.deleteMany({
      where: { userId: auth.context.userId, isRead: true },
    })

    return ok({ deleted: result.count })
  } catch (err) {
    console.error('[DELETE /api/notifications]', err)
    return serverError()
  }
}
