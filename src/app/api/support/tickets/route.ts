// src/app/api/support/tickets/route.ts
import { NextRequest } from 'next/server'
import {
  Prisma,
  Role,
  SupportTicketCategory,
  SupportTicketStatus,
  TaskPriority,
} from '@prisma/client'
import { z } from 'zod'
import { requireAuth } from '@/infrastructure/auth/providers/role-guard'
import { ADMIN_PERMISSION_KEYS, requireAdminPermission } from '@/lib/admin/permissions'
import { prisma } from '@/lib/prisma'
import { ok, created, fromAppError, serverError, badRequest } from '@/lib/api-response'
import { parsePagination } from '@/lib/api-pagination'
import { enforceChatRateLimit } from '@/lib/enforce-api-rate-limit'
import { isSupportStaff } from '@/lib/support/access'
import { notifySupportStaffNewTicket } from '@/lib/support/notify'

const CreateSchema = z.object({
  category: z.enum(['ACCOUNT', 'PAYMENT', 'VERIFICATION', 'APPOINTMENT', 'TECHNICAL', 'OTHER']),
  subject:  z.string().trim().min(3).max(200),
  body:     z.string().trim().min(5).max(5000),
})

const VALID_STATUSES = new Set<string>(Object.values(SupportTicketStatus))
const VALID_CATEGORIES = new Set<string>(Object.values(SupportTicketCategory))
const VALID_PRIORITIES = new Set<string>(Object.values(TaskPriority))

export async function GET(req: NextRequest) {
  try {
    const auth = await requireAuth()
    if (!auth.success) return fromAppError(auth.error)

    const { userId, role } = auth.context
    const staff = await isSupportStaff(userId, role)

    if (staff && role === Role.ADMIN) {
      const perm = await requireAdminPermission(ADMIN_PERMISSION_KEYS.canManageSupport)
      if (!perm.success) return fromAppError(perm.error)
    }

    const sp = req.nextUrl.searchParams
    const status = sp.get('status')
    const category = sp.get('category')
    const priority = sp.get('priority')
    const assigned = sp.get('assigned')
    const q = (sp.get('q') ?? '').trim()

    const { page, limit, skip } = parsePagination(sp, { limit: 20, maxLimit: 100 })

    const baseScope: Prisma.SupportTicketWhereInput = staff ? {} : { userId }
    const where: Prisma.SupportTicketWhereInput = { ...baseScope }

    if (status && status !== 'all' && VALID_STATUSES.has(status)) {
      where.status = status as SupportTicketStatus
    }
    if (category && category !== 'all' && VALID_CATEGORIES.has(category)) {
      where.category = category as SupportTicketCategory
    }
    if (priority && priority !== 'all' && VALID_PRIORITIES.has(priority)) {
      where.priority = priority as TaskPriority
    }
    if (staff && assigned && assigned !== 'all') {
      if (assigned === 'me') {
        where.assignedTo = userId
      } else if (assigned === 'unassigned') {
        where.assignedTo = null
      } else {
        where.assignedTo = assigned
      }
    }
    if (q) {
      where.OR = [
        { subject: { contains: q, mode: 'insensitive' } },
        ...(staff
          ? [
              { user: { piUsername: { contains: q, mode: 'insensitive' as const } } },
              { user: { email: { contains: q, mode: 'insensitive' as const } } },
            ]
          : []),
      ]
    }

    const [tickets, total, groupedCounts] = await Promise.all([
      prisma.supportTicket.findMany({
        where,
        orderBy: [{ updatedAt: 'desc' }],
        skip,
        take: limit,
        include: {
          user: { select: { piUsername: true, email: true, role: true } },
          assignee: { select: { id: true, piUsername: true, email: true } },
          _count: { select: { messages: true } },
          messages: {
            orderBy: { createdAt: 'desc' },
            take: 1,
            select: { body: true, createdAt: true, isStaffReply: true },
          },
        },
      }),
      prisma.supportTicket.count({ where }),
      prisma.supportTicket.groupBy({
        by: ['status'],
        where: baseScope,
        _count: { _all: true },
      }),
    ])

    const counts: Record<string, number> = {
      all: 0,
      OPEN: 0,
      WAITING_USER: 0,
      WAITING_SUPPORT: 0,
      RESOLVED: 0,
      CLOSED: 0,
    }
    for (const row of groupedCounts) {
      counts[row.status] = row._count._all
      counts.all += row._count._all
    }

    return ok(
      tickets.map((t) => ({
        id: t.id,
        category: t.category,
        subject: t.subject,
        status: t.status,
        priority: t.priority,
        assignedTo: t.assignedTo,
        lastReplyAt: t.lastReplyAt,
        createdAt: t.createdAt,
        updatedAt: t.updatedAt,
        messageCount: t._count.messages,
        user: {
          piUsername: t.user.piUsername,
          email: t.user.email,
          role: t.user.role,
        },
        assignee: t.assignee
          ? { id: t.assignee.id, piUsername: t.assignee.piUsername, email: t.assignee.email }
          : null,
        lastMessage: t.messages[0] ?? null,
      })),
      { total, page, limit, isStaff: staff, counts },
    )
  } catch (err) {
    console.error('[GET /api/support/tickets]', err)
    return serverError()
  }
}

export async function POST(req: NextRequest) {
  try {
    const limited = await enforceChatRateLimit(req)
    if (limited) return limited

    const auth = await requireAuth()
    if (!auth.success) return fromAppError(auth.error)

    const body = await req.json()
    const parsed = CreateSchema.safeParse(body)
    if (!parsed.success) return badRequest('بيانات غير صحيحة')

    const ticket = await prisma.$transaction(async (tx) => {
      const row = await tx.supportTicket.create({
        data: {
          userId: auth.context.userId,
          category: parsed.data.category,
          subject: parsed.data.subject,
          status: SupportTicketStatus.WAITING_SUPPORT,
          lastReplyAt: new Date(),
        },
      })
      await tx.supportTicketMessage.create({
        data: {
          ticketId: row.id,
          senderId: auth.context.userId,
          body: parsed.data.body,
          isStaffReply: false,
        },
      })
      return row
    })

    notifySupportStaffNewTicket(ticket.id, ticket.subject).catch(console.error)
    return created({ id: ticket.id })
  } catch (err) {
    console.error('[POST /api/support/tickets]', err)
    return serverError()
  }
}
