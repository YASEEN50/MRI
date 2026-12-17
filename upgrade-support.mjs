#!/usr/bin/env node
/**
 * upgrade-support.mjs
 *
 * Full upgrade & hardening of the Support Ticketing System:
 * 1. Fixes `isStaff` detection (server-authoritative `isSupportStaff` instead of guessing from `['OWNER', 'ADMIN']` so admins without `canManageSupport` can still submit & track their own tickets properly).
 * 2. Hardens `PATCH /api/support/tickets/[id]`: validates `assignedTo` is an active OWNER/ADMIN with `canManageSupport` (`isValidSupportAssignee`), clears `closedAt = null` on reopen, and notifies on assignment / status changes.
 * 3. Adds rate-limiting (`enforceChatRateLimit`) and `.trim()` validation on `POST /api/support/tickets` & `POST /api/support/tickets/[id]/messages`.
 * 4. Adds live status counts, search (`?q=`), category/priority/assignee filters, and pagination on `GET /api/support/tickets` + `/dashboard/support`.
 * 5. Adds reopen support, priority/assignee display, RTL/LTR logical spacing, error banners, and full 8-locale translations (`ar, en, fr, es, de, tr, ru, zh`).
 * 6. Adds unit tests (`src/lib/support/ticket-rules.test.ts` + notification route assertions).
 */

import fs from 'node:fs'
import path from 'node:path'

const ROOT = process.env.MRI_TARGET_DIR
  ? path.resolve(process.env.MRI_TARGET_DIR)
  : process.cwd()

const stats = {
  created: 0,
  updated: 0,
  skipped: 0,
  warnings: [],
}

function resolveFile(relPath) {
  return path.join(ROOT, relPath)
}

function readNormalized(relPath) {
  const full = resolveFile(relPath)
  if (!fs.existsSync(full)) return null
  const raw = fs.readFileSync(full, 'utf8')
  const eol = raw.includes('\r\n') ? '\r\n' : '\n'
  return { full, raw, norm: raw.replace(/\r\n/g, '\n'), eol }
}

function writeNormalized(full, normContent, eol) {
  fs.mkdirSync(path.dirname(full), { recursive: true })
  const out = eol === '\r\n' ? normContent.replace(/\n/g, '\r\n') : normContent
  fs.writeFileSync(full, out, 'utf8')
}

function writeIfChanged(relPath, content) {
  const existing = readNormalized(relPath)
  const norm = content.replace(/\r\n/g, '\n')
  if (!existing) {
    writeNormalized(resolveFile(relPath), norm, '\n')
    stats.created++
    return
  }
  if (existing.norm === norm) {
    stats.skipped++
    return
  }
  writeNormalized(existing.full, norm, existing.eol)
  stats.updated++
}

function replaceAllExact(relPath, alreadyApplied, pairs) {
  const file = readNormalized(relPath)
  if (!file) {
    stats.warnings.push(`Missing file: ${relPath}`)
    return
  }
  if (alreadyApplied(file.norm)) {
    stats.skipped++
    return
  }
  let updated = file.norm
  for (const [target, replacement] of pairs) {
    const tNorm = target.replace(/\r\n/g, '\n')
    const rNorm = replacement.replace(/\r\n/g, '\n')
    if (!updated.includes(tNorm)) {
      stats.warnings.push(`Target block not found in ${relPath}: ${tNorm.slice(0, 60)}`)
      return
    }
    updated = updated.replace(tNorm, rNorm)
  }
  if (updated === file.norm) {
    stats.skipped++
    return
  }
  writeNormalized(file.full, updated, file.eol)
  stats.updated++
}

function mergeLocaleJson(relPath, mutateFn) {
  const file = readNormalized(relPath)
  if (!file) {
    stats.warnings.push(`Missing locale file: ${relPath}`)
    return
  }
  let data
  try {
    data = JSON.parse(file.norm)
  } catch (err) {
    stats.warnings.push(`Invalid JSON in ${relPath}: ${err.message}`)
    return
  }
  const before = JSON.stringify(data, null, 2) + '\n'
  mutateFn(data)
  const after = JSON.stringify(data, null, 2) + '\n'
  if (before === after) {
    stats.skipped++
    return
  }
  writeNormalized(file.full, after, file.eol)
  stats.updated++
}

// -----------------------------------------------------------------------------
// 1. Pure Support Ticket Rules + Unit Tests
// -----------------------------------------------------------------------------
writeIfChanged(
  'src/lib/support/ticket-rules.ts',
  `// src/lib/support/ticket-rules.ts
import { SupportTicketStatus } from '@prisma/client'

export function isClosedSupportStatus(status: SupportTicketStatus): boolean {
  return status === SupportTicketStatus.CLOSED || status === SupportTicketStatus.RESOLVED
}

export function userMayReplyToTicket(status: SupportTicketStatus): boolean {
  return !isClosedSupportStatus(status)
}

export function computeClosedAtForStatusChange(
  nextStatus: SupportTicketStatus,
  now = new Date(),
): Date | null {
  return isClosedSupportStatus(nextStatus) ? now : null
}
`,
)

writeIfChanged(
  'src/lib/support/ticket-rules.test.ts',
  `import { describe, expect, it } from 'vitest'
import { SupportTicketStatus } from '@prisma/client'
import {
  isClosedSupportStatus,
  userMayReplyToTicket,
  computeClosedAtForStatusChange,
} from '@/lib/support/ticket-rules'

describe('support ticket rules', () => {
  it('treats RESOLVED and CLOSED as closed statuses', () => {
    expect(isClosedSupportStatus(SupportTicketStatus.RESOLVED)).toBe(true)
    expect(isClosedSupportStatus(SupportTicketStatus.CLOSED)).toBe(true)
    expect(isClosedSupportStatus(SupportTicketStatus.OPEN)).toBe(false)
    expect(isClosedSupportStatus(SupportTicketStatus.WAITING_USER)).toBe(false)
    expect(isClosedSupportStatus(SupportTicketStatus.WAITING_SUPPORT)).toBe(false)
  })

  it('blocks replies on closed or resolved tickets only', () => {
    expect(userMayReplyToTicket(SupportTicketStatus.OPEN)).toBe(true)
    expect(userMayReplyToTicket(SupportTicketStatus.WAITING_USER)).toBe(true)
    expect(userMayReplyToTicket(SupportTicketStatus.WAITING_SUPPORT)).toBe(true)
    expect(userMayReplyToTicket(SupportTicketStatus.RESOLVED)).toBe(false)
    expect(userMayReplyToTicket(SupportTicketStatus.CLOSED)).toBe(false)
  })

  it('sets closedAt on closing statuses and clears it when reopening', () => {
    const fixed = new Date('2026-01-01T10:00:00.000Z')
    expect(computeClosedAtForStatusChange(SupportTicketStatus.RESOLVED, fixed)).toEqual(fixed)
    expect(computeClosedAtForStatusChange(SupportTicketStatus.CLOSED, fixed)).toEqual(fixed)
    expect(computeClosedAtForStatusChange(SupportTicketStatus.OPEN, fixed)).toBeNull()
    expect(computeClosedAtForStatusChange(SupportTicketStatus.WAITING_SUPPORT, fixed)).toBeNull()
    expect(computeClosedAtForStatusChange(SupportTicketStatus.WAITING_USER, fixed)).toBeNull()
  })
})
`,
)

// -----------------------------------------------------------------------------
// 2. Access Helpers & Notifications
// -----------------------------------------------------------------------------
writeIfChanged(
  'src/lib/support/access.ts',
  `import { Role, SupportTicketStatus } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { ADMIN_PERMISSION_KEYS, hasAdminPermission } from '@/lib/admin/permissions'
import { userMayReplyToTicket } from '@/lib/support/ticket-rules'

export async function isSupportStaff(userId: string, role: Role): Promise<boolean> {
  if (role === Role.OWNER) return true
  if (role !== Role.ADMIN) return false
  return hasAdminPermission(userId, role, ADMIN_PERMISSION_KEYS.canManageSupport)
}

export async function isValidSupportAssignee(assigneeId: string): Promise<boolean> {
  const user = await prisma.user.findFirst({
    where: {
      id: assigneeId,
      deletedAt: null,
      isActive: true,
      role: { in: [Role.OWNER, Role.ADMIN] },
    },
    select: { id: true, role: true },
  })
  if (!user) return false
  return isSupportStaff(user.id, user.role)
}

export async function canAccessSupportTicket(
  ticket: { userId: string; assignedTo: string | null },
  userId: string,
  role: Role,
): Promise<boolean> {
  if (ticket.userId === userId) return true
  return isSupportStaff(userId, role)
}

export function userMayReply(status: SupportTicketStatus): boolean {
  return userMayReplyToTicket(status)
}

export async function listSupportStaffUserIds(): Promise<string[]> {
  const owners = await prisma.user.findMany({
    where: { role: Role.OWNER, deletedAt: null, isActive: true },
    select: { id: true },
  })
  const admins = await prisma.user.findMany({
    where: { role: Role.ADMIN, deletedAt: null, isActive: true },
    select: { id: true },
  })
  const staff: string[] = owners.map((o) => o.id)
  for (const admin of admins) {
    if (await hasAdminPermission(admin.id, Role.ADMIN, ADMIN_PERMISSION_KEYS.canManageSupport)) {
      staff.push(admin.id)
    }
  }
  return [...new Set(staff)]
}
`,
)

writeIfChanged(
  'src/lib/support/notify.ts',
  `import { SupportTicketStatus } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { listSupportStaffUserIds } from '@/lib/support/access'

export async function notifySupportStaffNewTicket(ticketId: string, subject: string) {
  const staffIds = await listSupportStaffUserIds()
  if (!staffIds.length) return
  await prisma.notification.createMany({
    data: staffIds.map((userId) => ({
      userId,
      title: '🎫 تذكرة دعم جديدة',
      body: subject.slice(0, 120),
      type: 'SUPPORT_TICKET_NEW',
      data: { ticketId },
    })),
  })
}

export async function notifyTicketUserReply(ticketId: string, userId: string, preview: string) {
  await prisma.notification.create({
    data: {
      userId,
      title: '💬 رد من فريق الدعم',
      body: preview.slice(0, 120),
      type: 'SUPPORT_TICKET_REPLY',
      data: { ticketId },
    },
  })
}

export async function notifySupportStaffUserReply(
  ticketId: string,
  subject: string,
  preview: string,
) {
  const staffIds = await listSupportStaffUserIds()
  if (!staffIds.length) return
  await prisma.notification.createMany({
    data: staffIds.map((userId) => ({
      userId,
      title: '📩 رد مستخدم على تذكرة',
      body: \`\${subject.slice(0, 40)} — \${preview.slice(0, 60)}\`,
      type: 'SUPPORT_TICKET_USER_REPLY',
      data: { ticketId },
    })),
  })
}

export async function notifyTicketAssigned(
  ticketId: string,
  assigneeId: string,
  subject: string,
) {
  await prisma.notification.create({
    data: {
      userId: assigneeId,
      title: '📌 تم إسناد تذكرة دعم إليك',
      body: subject.slice(0, 120),
      type: 'SUPPORT_TICKET_ASSIGNED',
      data: { ticketId },
    },
  })
}

export async function notifyTicketStatusChanged(
  ticketId: string,
  userId: string,
  status: SupportTicketStatus,
  subject: string,
) {
  const statusTitle =
    status === SupportTicketStatus.RESOLVED
      ? '✅ تم حل تذكرة الدعم'
      : status === SupportTicketStatus.CLOSED
        ? '🔒 تم إغلاق تذكرة الدعم'
        : '🔄 تم إعادة فتح تذكرة الدعم'
  await prisma.notification.create({
    data: {
      userId,
      title: statusTitle,
      body: subject.slice(0, 120),
      type: 'SUPPORT_TICKET_STATUS',
      data: { ticketId },
    },
  })
}
`,
)

replaceAllExact(
  'src/lib/notifications/routes.ts',
  (s) => s.includes('SUPPORT_TICKET_ASSIGNED') && s.includes('SUPPORT_TICKET_STATUS'),
  [
    [
      `  if (
    type === 'SUPPORT_TICKET_NEW' ||
    type === 'SUPPORT_TICKET_REPLY' ||
    type === 'SUPPORT_TICKET_USER_REPLY'
  ) {`,
      `  if (
    type === 'SUPPORT_TICKET_NEW' ||
    type === 'SUPPORT_TICKET_REPLY' ||
    type === 'SUPPORT_TICKET_USER_REPLY' ||
    type === 'SUPPORT_TICKET_ASSIGNED' ||
    type === 'SUPPORT_TICKET_STATUS'
  ) {`,
    ],
  ],
)

replaceAllExact(
  'src/lib/notifications/routes.test.ts',
  (s) => s.includes('SUPPORT_TICKET_ASSIGNED'),
  [
    [
      `    expect(notificationActionPath('REVIEW_RECEIVED', {}, 'FACILITY')).toBe('/dashboard/facility/reviews')
  })
})`,
      `    expect(notificationActionPath('REVIEW_RECEIVED', {}, 'FACILITY')).toBe('/dashboard/facility/reviews')
  })

  it('routes all support ticket notification types accurately', () => {
    expect(notificationActionPath('SUPPORT_TICKET_NEW', { ticketId: 't-1' }, 'OWNER')).toBe('/dashboard/support/t-1')
    expect(notificationActionPath('SUPPORT_TICKET_REPLY', { ticketId: 't-2' }, 'CLIENT')).toBe('/dashboard/support/t-2')
    expect(notificationActionPath('SUPPORT_TICKET_USER_REPLY', { ticketId: 't-3' }, 'ADMIN')).toBe('/dashboard/support/t-3')
    expect(notificationActionPath('SUPPORT_TICKET_ASSIGNED', { ticketId: 't-4' }, 'ADMIN')).toBe('/dashboard/support/t-4')
    expect(notificationActionPath('SUPPORT_TICKET_STATUS', { ticketId: 't-5' }, 'DOCTOR')).toBe('/dashboard/support/t-5')
    expect(notificationActionPath('SUPPORT_TICKET_NEW', {}, 'OWNER')).toBe('/dashboard/support')
  })
})`,
    ],
  ],
)

replaceAllExact(
  'src/components/NotificationBell.tsx',
  (s) => s.includes('SUPPORT_TICKET_NEW:') && s.includes('SUPPORT_TICKET_ASSIGNED:'),
  [
    [
      `  CHAT_CLOSED:                '🔚',
  DEFAULT:                    '🔔',`,
      `  CHAT_CLOSED:                '🔚',
  SUPPORT_TICKET_NEW:         '🎫',
  SUPPORT_TICKET_REPLY:       '💬',
  SUPPORT_TICKET_USER_REPLY:  '📩',
  SUPPORT_TICKET_ASSIGNED:    '📌',
  SUPPORT_TICKET_STATUS:      '🔄',
  DEFAULT:                    '🔔',`,
    ],
  ],
)

// -----------------------------------------------------------------------------
// 3. Support API Routes (Rate Limit, Trim, Filters, Counts, Safe Assignment, Reopen)
// -----------------------------------------------------------------------------
writeIfChanged(
  'src/app/api/support/tickets/route.ts',
  `// src/app/api/support/tickets/route.ts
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
`,
)

writeIfChanged(
  'src/app/api/support/tickets/[id]/route.ts',
  `// src/app/api/support/tickets/[id]/route.ts
import { NextRequest } from 'next/server'
import { Role, SupportTicketStatus, TaskPriority } from '@prisma/client'
import { z } from 'zod'
import { requireAuth } from '@/infrastructure/auth/providers/role-guard'
import { ADMIN_PERMISSION_KEYS, requireAdminPermission } from '@/lib/admin/permissions'
import { prisma } from '@/lib/prisma'
import { ok, fromAppError, serverError, badRequest, notFound, forbidden } from '@/lib/api-response'
import { UnauthorizedError } from '@/core/errors'
import {
  canAccessSupportTicket,
  isSupportStaff,
  isValidSupportAssignee,
} from '@/lib/support/access'
import {
  computeClosedAtForStatusChange,
  isClosedSupportStatus,
} from '@/lib/support/ticket-rules'
import { notifyTicketAssigned, notifyTicketStatusChanged } from '@/lib/support/notify'

const PatchSchema = z.object({
  status:     z.enum(['OPEN', 'WAITING_USER', 'WAITING_SUPPORT', 'RESOLVED', 'CLOSED']).optional(),
  priority:   z.enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT']).optional(),
  assignedTo: z.string().uuid().nullable().optional(),
})

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const auth = await requireAuth()
    if (!auth.success) return fromAppError(auth.error)

    const { id } = await params
    const ticket = await prisma.supportTicket.findUnique({
      where: { id },
      include: {
        user: { select: { id: true, piUsername: true, email: true, role: true } },
        assignee: { select: { id: true, piUsername: true, email: true } },
        messages: {
          orderBy: { createdAt: 'asc' },
          include: { sender: { select: { piUsername: true, email: true, role: true } } },
        },
      },
    })
    if (!ticket) return notFound('التذكرة غير موجودة')

    const allowed = await canAccessSupportTicket(ticket, auth.context.userId, auth.context.role)
    if (!allowed) return fromAppError(new UnauthorizedError('غير مصرح'))

    const staff = await isSupportStaff(auth.context.userId, auth.context.role)

    return ok({
      id: ticket.id,
      category: ticket.category,
      subject: ticket.subject,
      status: ticket.status,
      priority: ticket.priority,
      assignedTo: ticket.assignedTo,
      closedAt: ticket.closedAt,
      createdAt: ticket.createdAt,
      updatedAt: ticket.updatedAt,
      isStaff: staff,
      user: ticket.user,
      assignee: ticket.assignee,
      messages: ticket.messages.map((m) => ({
        id: m.id,
        body: m.body,
        isStaffReply: m.isStaffReply,
        createdAt: m.createdAt,
        sender: {
          piUsername: m.sender.piUsername,
          email: m.sender.email,
          role: m.sender.role,
        },
      })),
    })
  } catch (err) {
    console.error('[GET /api/support/tickets/[id]]', err)
    return serverError()
  }
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const auth = await requireAuth()
    if (!auth.success) return fromAppError(auth.error)

    const { id } = await params
    const ticket = await prisma.supportTicket.findUnique({ where: { id } })
    if (!ticket) return notFound('التذكرة غير موجودة')

    const body = await req.json()
    const parsed = PatchSchema.safeParse(body)
    if (!parsed.success) return badRequest('بيانات غير صحيحة')

    const staff = await isSupportStaff(auth.context.userId, auth.context.role)
    const isTicketOwner = ticket.userId === auth.context.userId

    if (!staff && !isTicketOwner) {
      return fromAppError(new UnauthorizedError('غير مصرح'))
    }
    if (staff && auth.context.role === Role.ADMIN) {
      const perm = await requireAdminPermission(ADMIN_PERMISSION_KEYS.canManageSupport)
      if (!perm.success) return fromAppError(perm.error)
    }

    const data: {
      status?: SupportTicketStatus
      priority?: TaskPriority
      assignedTo?: string | null
      closedAt?: Date | null
    } = {}

    if (staff) {
      if (parsed.data.status) {
        data.status = parsed.data.status
        data.closedAt = computeClosedAtForStatusChange(parsed.data.status)
      }
      if (parsed.data.priority) {
        data.priority = parsed.data.priority as TaskPriority
      }
      if (parsed.data.assignedTo !== undefined) {
        if (parsed.data.assignedTo !== null) {
          const validAssignee = await isValidSupportAssignee(parsed.data.assignedTo)
          if (!validAssignee) {
            return badRequest('الموظف المُسند إليه غير صالح أو لا يملك صلاحية الدعم')
          }
        }
        data.assignedTo = parsed.data.assignedTo
      }
    } else if (parsed.data.status === SupportTicketStatus.CLOSED) {
      data.status = SupportTicketStatus.CLOSED
      data.closedAt = new Date()
    } else {
      return forbidden('يمكنك إغلاق التذكرة فقط')
    }

    const updated = await prisma.supportTicket.update({ where: { id }, data })

    if (
      staff &&
      data.assignedTo &&
      data.assignedTo !== ticket.assignedTo &&
      data.assignedTo !== auth.context.userId
    ) {
      notifyTicketAssigned(id, data.assignedTo, ticket.subject).catch(console.error)
    }

    if (
      staff &&
      data.status &&
      data.status !== ticket.status &&
      ticket.userId !== auth.context.userId &&
      (isClosedSupportStatus(data.status) || isClosedSupportStatus(ticket.status))
    ) {
      notifyTicketStatusChanged(id, ticket.userId, data.status, ticket.subject).catch(console.error)
    }

    return ok({ id: updated.id, status: updated.status })
  } catch (err) {
    console.error('[PATCH /api/support/tickets/[id]]', err)
    return serverError()
  }
}
`,
)

replaceAllExact(
  'src/app/api/support/tickets/[id]/messages/route.ts',
  (s) => s.includes('z.string().trim().min(1).max(5000)'),
  [
    [
      'const MessageSchema = z.object({\n  body: z.string().min(1).max(5000),\n})',
      'const MessageSchema = z.object({\n  body: z.string().trim().min(1).max(5000),\n})',
    ],
  ],
)

// -----------------------------------------------------------------------------
// 4. 8-Locale Translations (`support` namespace)
// -----------------------------------------------------------------------------
const SUPPORT_TRANSLATIONS = {
  ar: {
    title: 'الدعم الفني',
    subtitleStaff: 'إدارة تذاكر المستخدمين والرد عليها',
    subtitleUser: 'تواصل مع فريق الدعم داخل المنصة',
    newTicketBtn: '+ تذكرة جديدة',
    createTitle: 'فتح تذكرة جديدة',
    categoryLabel: 'الفئة',
    subjectPlaceholder: 'موضوع مختصر',
    bodyPlaceholder: 'اشرح مشكلتك بالتفصيل...',
    submitBtn: 'إرسال',
    sendingBtn: 'جاري الإرسال...',
    cancelBtn: 'إلغاء',
    searchPlaceholder: 'ابحث في التذاكر أو اسم المستخدم...',
    filterAll: 'الكل',
    filterAllCategories: 'كل الفئات',
    filterAllPriorities: 'كل الأولويات',
    filterAllAssigned: 'كل التذاكر',
    filterAssignedMe: 'المُسندة لي',
    filterUnassigned: 'غير مُسندة',
    loading: 'جاري التحميل...',
    emptyStaff: 'لا توجد تذاكر مطابقة حالياً',
    emptyUser: 'لا توجد تذاكر — افتح تذكرة جديدة للتواصل مع الدعم',
    loadError: 'تعذّر تحميل التذاكر',
    createError: 'فشل إنشاء التذكرة',
    loadTicketError: 'تعذّر تحميل التذكرة',
    sendReplyError: 'فشل إرسال الرد',
    backToTickets: 'العودة للتذاكر',
    notFound: 'التذكرة غير موجودة',
    userFallback: 'مستخدم',
    priorityLabel: 'الأولوية',
    assignedToLabel: 'الإسناد إلى',
    unassignedOption: '— غير مُسند —',
    staffReplyLabel: 'فريق الدعم',
    youLabel: 'أنت',
    replyPlaceholder: 'اكتب ردك...',
    closeTicket: 'إغلاق التذكرة',
    reopenTicket: 'إعادة فتح التذكرة',
    closedNotice: 'هذه التذكرة مغلقة. افتح تذكرة جديدة إذا احتجت مساعدة إضافية.',
    messagesCount: '{count} رسائل',
    pageInfo: 'صفحة {page} من {totalPages}',
    prevPage: 'السابق',
    nextPage: 'التالي',
    categories: {
      ACCOUNT: 'حساب / تعليق',
      PAYMENT: 'دفع Pi / استرداد',
      VERIFICATION: 'تحقق طبيب / منشأة',
      APPOINTMENT: 'موعد / استشارة',
      TECHNICAL: 'مشكلة تقنية',
      OTHER: 'أخرى',
    },
    statuses: {
      OPEN: 'جديدة',
      WAITING_USER: 'بانتظار ردك',
      WAITING_SUPPORT: 'بانتظار الدعم',
      RESOLVED: 'تم الحل',
      CLOSED: 'مغلقة',
    },
    priorities: {
      LOW: 'منخفضة',
      MEDIUM: 'متوسطة',
      HIGH: 'عالية',
      URGENT: 'عاجلة',
    },
  },
  en: {
    title: 'Support Center',
    subtitleStaff: 'Manage user tickets and respond promptly',
    subtitleUser: 'Contact the platform support team',
    newTicketBtn: '+ New Ticket',
    createTitle: 'Open a New Ticket',
    categoryLabel: 'Category',
    subjectPlaceholder: 'Short subject',
    bodyPlaceholder: 'Describe your issue in detail...',
    submitBtn: 'Submit',
    sendingBtn: 'Sending...',
    cancelBtn: 'Cancel',
    searchPlaceholder: 'Search tickets or username...',
    filterAll: 'All',
    filterAllCategories: 'All categories',
    filterAllPriorities: 'All priorities',
    filterAllAssigned: 'All assignees',
    filterAssignedMe: 'Assigned to me',
    filterUnassigned: 'Unassigned',
    loading: 'Loading...',
    emptyStaff: 'No matching tickets found',
    emptyUser: 'No tickets yet — open a new ticket to contact support',
    loadError: 'Failed to load tickets',
    createError: 'Failed to create ticket',
    loadTicketError: 'Failed to load ticket',
    sendReplyError: 'Failed to send reply',
    backToTickets: 'Back to tickets',
    notFound: 'Ticket not found',
    userFallback: 'User',
    priorityLabel: 'Priority',
    assignedToLabel: 'Assign to',
    unassignedOption: '— Unassigned —',
    staffReplyLabel: 'Support Team',
    youLabel: 'You',
    replyPlaceholder: 'Write your reply...',
    closeTicket: 'Close ticket',
    reopenTicket: 'Reopen ticket',
    closedNotice: 'This ticket is closed. Open a new ticket if you need further help.',
    messagesCount: '{count} messages',
    pageInfo: 'Page {page} of {totalPages}',
    prevPage: 'Previous',
    nextPage: 'Next',
    categories: {
      ACCOUNT: 'Account / Suspension',
      PAYMENT: 'Pi Payment / Refund',
      VERIFICATION: 'Doctor / Facility Verification',
      APPOINTMENT: 'Appointment / Consultation',
      TECHNICAL: 'Technical Issue',
      OTHER: 'Other',
    },
    statuses: {
      OPEN: 'Open',
      WAITING_USER: 'Waiting for your reply',
      WAITING_SUPPORT: 'Waiting for support',
      RESOLVED: 'Resolved',
      CLOSED: 'Closed',
    },
    priorities: {
      LOW: 'Low',
      MEDIUM: 'Medium',
      HIGH: 'High',
      URGENT: 'Urgent',
    },
  },
  fr: {
    title: 'Centre d’assistance',
    subtitleStaff: 'Gérer les tickets utilisateurs et répondre',
    subtitleUser: 'Contacter l’équipe d’assistance de la plateforme',
    newTicketBtn: '+ Nouveau ticket',
    createTitle: 'Ouvrir un nouveau ticket',
    categoryLabel: 'Catégorie',
    subjectPlaceholder: 'Sujet bref',
    bodyPlaceholder: 'Décrivez votre problème en détail...',
    submitBtn: 'Envoyer',
    sendingBtn: 'Envoi...',
    cancelBtn: 'Annuler',
    searchPlaceholder: 'Rechercher par sujet ou utilisateur...',
    filterAll: 'Tous',
    filterAllCategories: 'Toutes les catégories',
    filterAllPriorities: 'Toutes les priorités',
    filterAllAssigned: 'Tous les responsables',
    filterAssignedMe: 'Assignés à moi',
    filterUnassigned: 'Non assignés',
    loading: 'Chargement...',
    emptyStaff: 'Aucun ticket correspondant',
    emptyUser: 'Aucun ticket — ouvrez un ticket pour contacter le support',
    loadError: 'Impossible de charger les tickets',
    createError: 'Échec de création du ticket',
    loadTicketError: 'Impossible de charger le ticket',
    sendReplyError: 'Échec de l’envoi de la réponse',
    backToTickets: 'Retour aux tickets',
    notFound: 'Ticket introuvable',
    userFallback: 'Utilisateur',
    priorityLabel: 'Priorité',
    assignedToLabel: 'Assigner à',
    unassignedOption: '— Non assigné —',
    staffReplyLabel: 'Équipe d’assistance',
    youLabel: 'Vous',
    replyPlaceholder: 'Écrivez votre réponse...',
    closeTicket: 'Fermer le ticket',
    reopenTicket: 'Rouvrir le ticket',
    closedNotice: 'Ce ticket est fermé. Ouvrez un nouveau ticket si besoin.',
    messagesCount: '{count} messages',
    pageInfo: 'Page {page} sur {totalPages}',
    prevPage: 'Précédent',
    nextPage: 'Suivant',
    categories: {
      ACCOUNT: 'Compte / Suspension',
      PAYMENT: 'Paiement Pi / Remboursement',
      VERIFICATION: 'Vérification médecin / établissement',
      APPOINTMENT: 'Rendez-vous / Consultation',
      TECHNICAL: 'Problème technique',
      OTHER: 'Autre',
    },
    statuses: {
      OPEN: 'Ouvert',
      WAITING_USER: 'En attente de votre réponse',
      WAITING_SUPPORT: 'En attente du support',
      RESOLVED: 'Résolu',
      CLOSED: 'Fermé',
    },
    priorities: {
      LOW: 'Basse',
      MEDIUM: 'Moyenne',
      HIGH: 'Haute',
      URGENT: 'Urgente',
    },
  },
  es: {
    title: 'Centro de soporte',
    subtitleStaff: 'Gestionar tickets de usuarios y responder',
    subtitleUser: 'Contacta con el equipo de soporte de la plataforma',
    newTicketBtn: '+ Nuevo ticket',
    createTitle: 'Abrir un nuevo ticket',
    categoryLabel: 'Categoría',
    subjectPlaceholder: 'Asunto breve',
    bodyPlaceholder: 'Describe tu problema en detalle...',
    submitBtn: 'Enviar',
    sendingBtn: 'Enviando...',
    cancelBtn: 'Cancelar',
    searchPlaceholder: 'Buscar tickets o usuario...',
    filterAll: 'Todos',
    filterAllCategories: 'Todas las categorías',
    filterAllPriorities: 'Todas las prioridades',
    filterAllAssigned: 'Todos los asignados',
    filterAssignedMe: 'Asignados a mí',
    filterUnassigned: 'Sin asignar',
    loading: 'Cargando...',
    emptyStaff: 'No hay tickets coincidentes',
    emptyUser: 'Sin tickets — abre un ticket para contactar con soporte',
    loadError: 'No se pudieron cargar los tickets',
    createError: 'Error al crear el ticket',
    loadTicketError: 'No se pudo cargar el ticket',
    sendReplyError: 'Error al enviar la respuesta',
    backToTickets: 'Volver a tickets',
    notFound: 'Ticket no encontrado',
    userFallback: 'Usuario',
    priorityLabel: 'Prioridad',
    assignedToLabel: 'Asignar a',
    unassignedOption: '— Sin asignar —',
    staffReplyLabel: 'Equipo de soporte',
    youLabel: 'Tú',
    replyPlaceholder: 'Escribe tu respuesta...',
    closeTicket: 'Cerrar ticket',
    reopenTicket: 'Reabrir ticket',
    closedNotice: 'Este ticket está cerrado. Abre uno nuevo si necesitas más ayuda.',
    messagesCount: '{count} mensajes',
    pageInfo: 'Página {page} de {totalPages}',
    prevPage: 'Anterior',
    nextPage: 'Siguiente',
    categories: {
      ACCOUNT: 'Cuenta / Suspensión',
      PAYMENT: 'Pago Pi / Reembolso',
      VERIFICATION: 'Verificación médico / centro',
      APPOINTMENT: 'Cita / Consulta',
      TECHNICAL: 'Problema técnico',
      OTHER: 'Otro',
    },
    statuses: {
      OPEN: 'Abierto',
      WAITING_USER: 'Esperando tu respuesta',
      WAITING_SUPPORT: 'Esperando soporte',
      RESOLVED: 'Resuelto',
      CLOSED: 'Cerrado',
    },
    priorities: {
      LOW: 'Baja',
      MEDIUM: 'Media',
      HIGH: 'Alta',
      URGENT: 'Urgente',
    },
  },
  de: {
    title: 'Support-Center',
    subtitleStaff: 'Benutzertickets verwalten und beantworten',
    subtitleUser: 'Plattform-Supportteam kontaktieren',
    newTicketBtn: '+ Neues Ticket',
    createTitle: 'Neues Ticket eröffnen',
    categoryLabel: 'Kategorie',
    subjectPlaceholder: 'Kurzer Betreff',
    bodyPlaceholder: 'Beschreiben Sie Ihr Problem ausführlich...',
    submitBtn: 'Senden',
    sendingBtn: 'Wird gesendet...',
    cancelBtn: 'Abbrechen',
    searchPlaceholder: 'Tickets oder Benutzername suchen...',
    filterAll: 'Alle',
    filterAllCategories: 'Alle Kategorien',
    filterAllPriorities: 'Alle Prioritäten',
    filterAllAssigned: 'Alle Zuständigen',
    filterAssignedMe: 'Mir zugewiesen',
    filterUnassigned: 'Nicht zugewiesen',
    loading: 'Wird geladen...',
    emptyStaff: 'Keine passenden Tickets gefunden',
    emptyUser: 'Noch keine Tickets — eröffnen Sie ein Ticket für Support',
    loadError: 'Tickets konnten nicht geladen werden',
    createError: 'Ticket konnte nicht erstellt werden',
    loadTicketError: 'Ticket konnte nicht geladen werden',
    sendReplyError: 'Antwort konnte nicht gesendet werden',
    backToTickets: 'Zurück zu den Tickets',
    notFound: 'Ticket nicht gefunden',
    userFallback: 'Benutzer',
    priorityLabel: 'Priorität',
    assignedToLabel: 'Zuweisen an',
    unassignedOption: '— Nicht zugewiesen —',
    staffReplyLabel: 'Support-Team',
    youLabel: 'Sie',
    replyPlaceholder: 'Antwort schreiben...',
    closeTicket: 'Ticket schließen',
    reopenTicket: 'Ticket wieder öffnen',
    closedNotice: 'Dieses Ticket ist geschlossen. Eröffnen Sie bei Bedarf ein neues Ticket.',
    messagesCount: '{count} Nachrichten',
    pageInfo: 'Seite {page} von {totalPages}',
    prevPage: 'Zurück',
    nextPage: 'Weiter',
    categories: {
      ACCOUNT: 'Konto / Sperrung',
      PAYMENT: 'Pi-Zahlung / Erstattung',
      VERIFICATION: 'Arzt- / Einrichtungsverifizierung',
      APPOINTMENT: 'Termin / Beratung',
      TECHNICAL: 'Technisches Problem',
      OTHER: 'Sonstiges',
    },
    statuses: {
      OPEN: 'Offen',
      WAITING_USER: 'Wartet auf Ihre Antwort',
      WAITING_SUPPORT: 'Wartet auf Support',
      RESOLVED: 'Gelöst',
      CLOSED: 'Geschlossen',
    },
    priorities: {
      LOW: 'Niedrig',
      MEDIUM: 'Mittel',
      HIGH: 'Hoch',
      URGENT: 'Dringend',
    },
  },
  tr: {
    title: 'Destek Merkezi',
    subtitleStaff: 'Kullanıcı taleplerini yönetin ve yanıtlayın',
    subtitleUser: 'Platform destek ekibiyle iletişime geçin',
    newTicketBtn: '+ Yeni Talep',
    createTitle: 'Yeni Destek Talebi Aç',
    categoryLabel: 'Kategori',
    subjectPlaceholder: 'Kısa konu',
    bodyPlaceholder: 'Sorununuzu ayrıntılı olarak açıklayın...',
    submitBtn: 'Gönder',
    sendingBtn: 'Gönderiliyor...',
    cancelBtn: 'İptal',
    searchPlaceholder: 'Talep veya kullanıcı adı ara...',
    filterAll: 'Tümü',
    filterAllCategories: 'Tüm kategoriler',
    filterAllPriorities: 'Tüm öncelikler',
    filterAllAssigned: 'Tüm atamalar',
    filterAssignedMe: 'Bana atananlar',
    filterUnassigned: 'Atanmamış',
    loading: 'Yükleniyor...',
    emptyStaff: 'Eşleşen talep bulunamadı',
    emptyUser: 'Henüz talep yok — destek almak için yeni talep açın',
    loadError: 'Talepler yüklenemedi',
    createError: 'Talep oluşturulamadı',
    loadTicketError: 'Talep yüklenemedi',
    sendReplyError: 'Yanıt gönderilemedi',
    backToTickets: 'Taleplere dön',
    notFound: 'Talep bulunamadı',
    userFallback: 'Kullanıcı',
    priorityLabel: 'Öncelik',
    assignedToLabel: 'Atanan kişi',
    unassignedOption: '— Atanmadı —',
    staffReplyLabel: 'Destek Ekibi',
    youLabel: 'Siz',
    replyPlaceholder: 'Yanıtınızı yazın...',
    closeTicket: 'Talebi kapat',
    reopenTicket: 'Talebi yeniden aç',
    closedNotice: 'Bu talep kapatıldı. Ek yardıma ihtiyacınız varsa yeni bir talep açın.',
    messagesCount: '{count} mesaj',
    pageInfo: 'Sayfa {page} / {totalPages}',
    prevPage: 'Önceki',
    nextPage: 'Sonraki',
    categories: {
      ACCOUNT: 'Hesap / Askıya Alma',
      PAYMENT: 'Pi Ödemesi / İade',
      VERIFICATION: 'Doktor / Kurum Doğrulama',
      APPOINTMENT: 'Randevu / Danışma',
      TECHNICAL: 'Teknik Sorun',
      OTHER: 'Diğer',
    },
    statuses: {
      OPEN: 'Açık',
      WAITING_USER: 'Yanıtınız bekleniyor',
      WAITING_SUPPORT: 'Destek bekleniyor',
      RESOLVED: 'Çözüldü',
      CLOSED: 'Kapatıldı',
    },
    priorities: {
      LOW: 'Düşük',
      MEDIUM: 'Orta',
      HIGH: 'Yüksek',
      URGENT: 'Acil',
    },
  },
  ru: {
    title: 'Служба поддержки',
    subtitleStaff: 'Управление обращениями пользователей и ответы',
    subtitleUser: 'Свяжитесь со службой поддержки платформы',
    newTicketBtn: '+ Новое обращение',
    createTitle: 'Открыть новое обращение',
    categoryLabel: 'Категория',
    subjectPlaceholder: 'Краткая тема',
    bodyPlaceholder: 'Подробно опишите вашу проблему...',
    submitBtn: 'Отправить',
    sendingBtn: 'Отправка...',
    cancelBtn: 'Отмена',
    searchPlaceholder: 'Поиск по теме или пользователю...',
    filterAll: 'Все',
    filterAllCategories: 'Все категории',
    filterAllPriorities: 'Все приоритеты',
    filterAllAssigned: 'Все обращения',
    filterAssignedMe: 'Назначенные мне',
    filterUnassigned: 'Не назначены',
    loading: 'Загрузка...',
    emptyStaff: 'Подходящих обращений не найдено',
    emptyUser: 'Обращений пока нет — создайте новое для связи с поддержкой',
    loadError: 'Не удалось загрузить обращения',
    createError: 'Не удалось создать обращение',
    loadTicketError: 'Не удалось загрузить обращение',
    sendReplyError: 'Не удалось отправить ответ',
    backToTickets: 'К списку обращений',
    notFound: 'Обращение не найдено',
    userFallback: 'Пользователь',
    priorityLabel: 'Приоритет',
    assignedToLabel: 'Назначить',
    unassignedOption: '— Не назначен —',
    staffReplyLabel: 'Служба поддержки',
    youLabel: 'Вы',
    replyPlaceholder: 'Напишите ответ...',
    closeTicket: 'Закрыть обращение',
    reopenTicket: 'Открыть заново',
    closedNotice: 'Обращение закрыто. При необходимости создайте новое обращение.',
    messagesCount: '{count} сообщ.',
    pageInfo: 'Стр. {page} из {totalPages}',
    prevPage: 'Назад',
    nextPage: 'Далее',
    categories: {
      ACCOUNT: 'Аккаунт / Блокировка',
      PAYMENT: 'Оплата Pi / Возврат',
      VERIFICATION: 'Верификация врача / клиники',
      APPOINTMENT: 'Запись / Консультация',
      TECHNICAL: 'Техническая проблема',
      OTHER: 'Другое',
    },
    statuses: {
      OPEN: 'Открыто',
      WAITING_USER: 'Ожидает вашего ответа',
      WAITING_SUPPORT: 'Ожидает поддержки',
      RESOLVED: 'Решено',
      CLOSED: 'Закрыто',
    },
    priorities: {
      LOW: 'Низкий',
      MEDIUM: 'Средний',
      HIGH: 'Высокий',
      URGENT: 'Срочный',
    },
  },
  zh: {
    title: '技术支持中心',
    subtitleStaff: '管理用户工单并及时回复',
    subtitleUser: '在平台内联系支持团队',
    newTicketBtn: '+ 新建工单',
    createTitle: '提交新工单',
    categoryLabel: '分类',
    subjectPlaceholder: '简短主题',
    bodyPlaceholder: '请详细描述您的问题...',
    submitBtn: '提交',
    sendingBtn: '正在提交...',
    cancelBtn: '取消',
    searchPlaceholder: '搜索工单主题或用户名...',
    filterAll: '全部',
    filterAllCategories: '全部分类',
    filterAllPriorities: '全部优先级',
    filterAllAssigned: '全部指派',
    filterAssignedMe: '指派给我',
    filterUnassigned: '未指派',
    loading: '加载中...',
    emptyStaff: '暂无符合条件的工单',
    emptyUser: '暂无工单 — 点击新建工单联系支持团队',
    loadError: '加载工单失败',
    createError: '创建工单失败',
    loadTicketError: '加载工单详情失败',
    sendReplyError: '发送回复失败',
    backToTickets: '返回工单列表',
    notFound: '未找到该工单',
    userFallback: '用户',
    priorityLabel: '优先级',
    assignedToLabel: '指派给',
    unassignedOption: '— 未指派 —',
    staffReplyLabel: '支持团队',
    youLabel: '您',
    replyPlaceholder: '输入回复内容...',
    closeTicket: '关闭工单',
    reopenTicket: '重新打开',
    closedNotice: '此工单已关闭。如需进一步协助，请创建新工单。',
    messagesCount: '{count} 条消息',
    pageInfo: '第 {page} 页，共 {totalPages} 页',
    prevPage: '上一页',
    nextPage: '下一页',
    categories: {
      ACCOUNT: '账号 / 封禁问题',
      PAYMENT: 'Pi 支付 / 退款',
      VERIFICATION: '医生 / 机构认证',
      APPOINTMENT: '预约 / 问诊',
      TECHNICAL: '技术问题',
      OTHER: '其他',
    },
    statuses: {
      OPEN: '新建',
      WAITING_USER: '等待您回复',
      WAITING_SUPPORT: '等待客服处理',
      RESOLVED: '已解决',
      CLOSED: '已关闭',
    },
    priorities: {
      LOW: '低',
      MEDIUM: '中',
      HIGH: '高',
      URGENT: '紧急',
    },
  },
}

for (const [loc, pack] of Object.entries(SUPPORT_TRANSLATIONS)) {
  mergeLocaleJson(`src/messages/${loc}.json`, (json) => {
    json.support = pack
  })
}

// -----------------------------------------------------------------------------
// 5. Frontend Support Pages (8-locale i18n, real isStaff, search/filters/pagination)
// -----------------------------------------------------------------------------
writeIfChanged(
  'src/app/dashboard/support/page.tsx',
  `'use client'

import { useCallback, useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import DashboardShell from '@/components/dashboard/DashboardShell'
import { useAppLocale } from '@/hooks/useAppLocale'
import { useRequireAuth } from '@/hooks/useRequireAuth'
import { getApiError, isApiSuccess } from '@/lib/api-client'
import { SUPPORT_CATEGORY_LABELS, SUPPORT_STATUS_LABELS } from '@/lib/support/constants'

const CATEGORIES = Object.keys(SUPPORT_CATEGORY_LABELS) as (keyof typeof SUPPORT_CATEGORY_LABELS)[]

const CATEGORY_ICONS: Record<keyof typeof SUPPORT_CATEGORY_LABELS, string> = {
  ACCOUNT: '👤',
  PAYMENT: 'π',
  VERIFICATION: '✅',
  APPOINTMENT: '📅',
  TECHNICAL: '🔧',
  OTHER: '💬',
}

const STATUS_COLORS: Record<keyof typeof SUPPORT_STATUS_LABELS, string> = {
  OPEN: '#6366f1',
  WAITING_USER: '#f59e0b',
  WAITING_SUPPORT: '#22d3ee',
  RESOLVED: '#10b981',
  CLOSED: '#64748b',
}

const PRIORITY_STYLES: Record<string, string> = {
  URGENT: 'bg-red-500/20 text-red-300 border-red-500/30',
  HIGH: 'bg-amber-500/20 text-amber-300 border-amber-500/30',
  MEDIUM: 'bg-blue-500/15 text-blue-300 border-blue-500/25',
  LOW: 'bg-slate-500/15 text-slate-300 border-slate-500/25',
}

interface TicketRow {
  id: string
  category: keyof typeof SUPPORT_CATEGORY_LABELS
  subject: string
  status: keyof typeof SUPPORT_STATUS_LABELS
  priority: string
  messageCount?: number
  createdAt: string
  user?: { piUsername?: string | null; email?: string | null; role?: string }
  assignee?: { id?: string; piUsername?: string | null; email?: string | null } | null
  lastMessage?: { body: string } | null
}

const PAGE_LIMIT = 20

export default function SupportPage() {
  const { isLoading, isAuthenticated } = useRequireAuth()
  const { dir, dateLocale } = useAppLocale()
  const t = useTranslations('support')
  const router = useRouter()

  const [isStaff, setIsStaff] = useState(false)
  const [tickets, setTickets] = useState<TicketRow[]>([])
  const [counts, setCounts] = useState<Record<string, number>>({})
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(true)
  const [filter, setFilter] = useState('all')
  const [categoryFilter, setCategoryFilter] = useState('all')
  const [priorityFilter, setPriorityFilter] = useState('all')
  const [assignedFilter, setAssignedFilter] = useState('all')
  const [searchInput, setSearchInput] = useState('')
  const [searchQuery, setSearchQuery] = useState('')
  const [showForm, setShowForm] = useState(false)
  const [form, setForm] = useState({ category: 'OTHER', subject: '', body: '' })
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState('')

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setPage(1)
      setSearchQuery(searchInput.trim())
    }, 300)
    return () => window.clearTimeout(timer)
  }, [searchInput])

  const load = useCallback(async () => {
    setLoading(true)
    setErr('')
    try {
      const sp = new URLSearchParams({ page: String(page), limit: String(PAGE_LIMIT) })
      if (filter !== 'all') sp.set('status', filter)
      if (categoryFilter !== 'all') sp.set('category', categoryFilter)
      if (priorityFilter !== 'all') sp.set('priority', priorityFilter)
      if (assignedFilter !== 'all') sp.set('assigned', assignedFilter)
      if (searchQuery) sp.set('q', searchQuery)

      const res = await fetch(\`/api/support/tickets?\${sp.toString()}\`)
      const json = await res.json()
      if (!isApiSuccess(json)) {
        setErr(getApiError(json) ?? t('loadError'))
        setTickets([])
        return
      }
      setTickets((json.data as TicketRow[]) ?? [])
      const meta = json.meta as {
        total?: number
        isStaff?: boolean
        counts?: Record<string, number>
      } | undefined
      setTotal(meta?.total ?? 0)
      if (typeof meta?.isStaff === 'boolean') setIsStaff(meta.isStaff)
      if (meta?.counts) setCounts(meta.counts)
    } catch {
      setErr(t('loadError'))
    } finally {
      setLoading(false)
    }
  }, [page, filter, categoryFilter, priorityFilter, assignedFilter, searchQuery, t])

  useEffect(() => {
    if (isLoading || !isAuthenticated) return
    void load()
  }, [isLoading, isAuthenticated, load])

  async function createTicket() {
    if (!form.subject.trim() || !form.body.trim()) return
    setSaving(true)
    setErr('')
    try {
      const res = await fetch('/api/support/tickets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      })
      const json = await res.json()
      const errMsg = getApiError(json)
      if (errMsg) {
        setErr(errMsg)
        return
      }
      const id = json.data?.id
      setShowForm(false)
      setForm({ category: 'OTHER', subject: '', body: '' })
      if (id) router.push(\`/dashboard/support/\${id}\`)
      else void load()
    } catch {
      setErr(t('createError'))
    } finally {
      setSaving(false)
    }
  }

  const totalPages = Math.max(1, Math.ceil(total / PAGE_LIMIT))

  if (isLoading) {
    return (
      <DashboardShell>
        <div className="min-h-[50vh] flex items-center justify-center">
          <div className="animate-spin w-8 h-8 border-2 border-primary border-t-transparent rounded-full" />
        </div>
      </DashboardShell>
    )
  }

  return (
    <DashboardShell>
      <div className="max-w-5xl mx-auto px-4 py-8" dir={dir}>
        <div className="flex items-center justify-between mb-6 gap-4 flex-wrap">
          <div>
            <h1 className="text-2xl font-bold text-white">🎫 {t('title')}</h1>
            <p className="text-slate-400 text-sm mt-1">
              {isStaff ? t('subtitleStaff') : t('subtitleUser')}
            </p>
          </div>
          {!isStaff && (
            <button
              type="button"
              onClick={() => setShowForm((v) => !v)}
              className="px-4 py-2 rounded-xl bg-primary text-white text-sm font-medium"
            >
              {t('newTicketBtn')}
            </button>
          )}
        </div>

        {showForm && !isStaff && (
          <div className="mpi-card p-5 mb-6 space-y-4">
            <h2 className="text-white font-semibold">{t('createTitle')}</h2>
            <select
              className="w-full rounded-lg bg-slate-900 border border-slate-700 text-white p-2"
              value={form.category}
              onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))}
            >
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {t(\`categories.\${c}\`)}
                </option>
              ))}
            </select>
            <input
              className="w-full rounded-lg bg-slate-900 border border-slate-700 text-white p-2"
              placeholder={t('subjectPlaceholder')}
              value={form.subject}
              onChange={(e) => setForm((f) => ({ ...f, subject: e.target.value }))}
            />
            <textarea
              className="w-full rounded-lg bg-slate-900 border border-slate-700 text-white p-2 min-h-[120px]"
              placeholder={t('bodyPlaceholder')}
              value={form.body}
              onChange={(e) => setForm((f) => ({ ...f, body: e.target.value }))}
            />
            {err && <p className="text-red-400 text-sm">{err}</p>}
            <div className="flex gap-2">
              <button
                type="button"
                disabled={saving}
                onClick={() => void createTicket()}
                className="px-4 py-2 rounded-lg bg-primary text-white disabled:opacity-50"
              >
                {saving ? t('sendingBtn') : t('submitBtn')}
              </button>
              <button type="button" onClick={() => setShowForm(false)} className="text-slate-400 text-sm">
                {t('cancelBtn')}
              </button>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
          <input
            type="search"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder={t('searchPlaceholder')}
            className="rounded-xl bg-slate-900 border border-slate-700 text-white px-3 py-2 text-sm focus:outline-none focus:border-primary"
          />
          <select
            value={categoryFilter}
            onChange={(e) => {
              setPage(1)
              setCategoryFilter(e.target.value)
            }}
            className="rounded-xl bg-slate-900 border border-slate-700 text-white px-3 py-2 text-sm focus:outline-none focus:border-primary"
          >
            <option value="all">{t('filterAllCategories')}</option>
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {t(\`categories.\${c}\`)}
              </option>
            ))}
          </select>
          <select
            value={priorityFilter}
            onChange={(e) => {
              setPage(1)
              setPriorityFilter(e.target.value)
            }}
            className="rounded-xl bg-slate-900 border border-slate-700 text-white px-3 py-2 text-sm focus:outline-none focus:border-primary"
          >
            <option value="all">{t('filterAllPriorities')}</option>
            {(['URGENT', 'HIGH', 'MEDIUM', 'LOW'] as const).map((p) => (
              <option key={p} value={p}>
                {t(\`priorities.\${p}\`)}
              </option>
            ))}
          </select>
          {isStaff && (
            <select
              value={assignedFilter}
              onChange={(e) => {
                setPage(1)
                setAssignedFilter(e.target.value)
              }}
              className="rounded-xl bg-slate-900 border border-slate-700 text-white px-3 py-2 text-sm focus:outline-none focus:border-primary"
            >
              <option value="all">{t('filterAllAssigned')}</option>
              <option value="me">{t('filterAssignedMe')}</option>
              <option value="unassigned">{t('filterUnassigned')}</option>
            </select>
          )}
        </div>

        <div className="flex gap-2 mb-6 flex-wrap">
          {['all', 'WAITING_SUPPORT', 'WAITING_USER', 'OPEN', 'RESOLVED', 'CLOSED'].map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => {
                setPage(1)
                setFilter(s)
              }}
              className={\`px-3 py-1.5 rounded-full text-xs border transition-colors flex items-center gap-1.5 \${
                filter === s
                  ? 'bg-primary/20 border-primary text-primary'
                  : 'border-slate-700 text-slate-400 hover:border-slate-500'
              }\`}
            >
              <span>{s === 'all' ? t('filterAll') : t(\`statuses.\${s}\`)}</span>
              {typeof counts[s] === 'number' && (
                <span className="px-1.5 py-0.2 rounded-full bg-white/10 text-[10px]">{counts[s]}</span>
              )}
            </button>
          ))}
        </div>

        {err && !showForm && (
          <div className="mb-4 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">
            {err}
          </div>
        )}

        {loading ? (
          <p className="text-slate-400 text-center py-12">{t('loading')}</p>
        ) : tickets.length === 0 ? (
          <div className="mpi-card p-10 text-center text-slate-400">
            <p className="text-4xl mb-3">🎫</p>
            <p>{isStaff ? t('emptyStaff') : t('emptyUser')}</p>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {tickets.map((ticket) => {
                const clr = STATUS_COLORS[ticket.status]
                const priorityStyle = PRIORITY_STYLES[ticket.priority] ?? PRIORITY_STYLES.MEDIUM
                return (
                  <Link
                    key={ticket.id}
                    href={\`/dashboard/support/\${ticket.id}\`}
                    className="block rounded-2xl p-5 transition-all hover:scale-[1.01] hover:shadow-lg"
                    style={{ background: \`\${clr}12\`, border: \`1px solid \${clr}35\` }}
                  >
                    <div className="flex items-start justify-between gap-3 mb-3">
                      <div
                        className="w-11 h-11 rounded-xl flex items-center justify-center text-xl shrink-0"
                        style={{ background: \`\${clr}20\`, border: \`1px solid \${clr}40\` }}
                      >
                        {CATEGORY_ICONS[ticket.category]}
                      </div>
                      <div className="flex items-center gap-1.5 flex-wrap justify-end">
                        <span className={\`text-[11px] px-2 py-0.5 rounded-full border \${priorityStyle}\`}>
                          {t(\`priorities.\${ticket.priority}\`)}
                        </span>
                        <span
                          className="text-xs px-2.5 py-1 rounded-full font-medium shrink-0"
                          style={{ background: \`\${clr}25\`, color: clr }}
                        >
                          {t(\`statuses.\${ticket.status}\`)}
                        </span>
                      </div>
                    </div>

                    <p className="text-white font-semibold leading-snug mb-1">{ticket.subject}</p>
                    <p className="text-slate-500 text-xs mb-2">{t(\`categories.\${ticket.category}\`)}</p>

                    {isStaff && ticket.user && (
                      <p className="text-slate-400 text-xs mb-2">
                        @{ticket.user.piUsername ?? ticket.user.email ?? t('userFallback')} · {ticket.user.role}
                        {ticket.assignee && (
                          <span className="text-cyan-400">
                            {' '}
                            · 📌 {ticket.assignee.piUsername ? \`@\${ticket.assignee.piUsername}\` : ticket.assignee.email}
                          </span>
                        )}
                      </p>
                    )}

                    {ticket.lastMessage && (
                      <p className="text-slate-400 text-sm line-clamp-2 mb-3">{ticket.lastMessage.body}</p>
                    )}

                    <div className="flex items-center justify-between text-slate-500 text-xs">
                      <span>
                        {new Date(ticket.createdAt).toLocaleDateString(dateLocale, {
                          year: 'numeric',
                          month: 'short',
                          day: 'numeric',
                        })}
                      </span>
                      {typeof ticket.messageCount === 'number' && (
                        <span>{t('messagesCount', { count: ticket.messageCount })}</span>
                      )}
                    </div>
                  </Link>
                )
              })}
            </div>

            {totalPages > 1 && (
              <div className="flex items-center justify-center gap-3 mt-8">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="px-4 py-2 rounded-xl border border-slate-700 text-slate-300 text-sm disabled:opacity-40 hover:border-slate-500"
                >
                  {t('prevPage')}
                </button>
                <span className="text-xs text-slate-400">
                  {t('pageInfo', { page, totalPages })}
                </span>
                <button
                  type="button"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="px-4 py-2 rounded-xl border border-slate-700 text-slate-300 text-sm disabled:opacity-40 hover:border-slate-500"
                >
                  {t('nextPage')}
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </DashboardShell>
  )
}
`,
)

writeIfChanged(
  'src/app/dashboard/support/[id]/page.tsx',
  `'use client'

import { useCallback, useEffect, useState } from 'react'
import { useParams } from 'next/navigation'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import DashboardShell from '@/components/dashboard/DashboardShell'
import { useAppLocale } from '@/hooks/useAppLocale'
import { useRequireAuth } from '@/hooks/useRequireAuth'
import { getApiError, isApiSuccess } from '@/lib/api-client'
import { SUPPORT_CATEGORY_LABELS, SUPPORT_PRIORITY_LABELS, SUPPORT_STATUS_LABELS } from '@/lib/support/constants'

interface Message {
  id: string
  body: string
  isStaffReply: boolean
  createdAt: string
  sender: { piUsername?: string | null; email?: string | null; role?: string }
}

interface TicketDetail {
  id: string
  subject: string
  category: keyof typeof SUPPORT_CATEGORY_LABELS
  status: keyof typeof SUPPORT_STATUS_LABELS
  priority: string
  assignedTo?: string | null
  isStaff?: boolean
  messages: Message[]
  user?: { piUsername?: string | null; email?: string | null; role?: string }
}

interface StaffOption {
  id: string
  label: string
}

export default function SupportTicketPage() {
  const { isLoading, isAuthenticated } = useRequireAuth()
  const { dir, dateLocale } = useAppLocale()
  const t = useTranslations('support')
  const params = useParams()
  const id = params?.id as string

  const [ticket, setTicket] = useState<TicketDetail | null>(null)
  const [staff, setStaff] = useState<StaffOption[]>([])
  const [reply, setReply] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState('')

  const isStaff = Boolean(ticket?.isStaff)

  const load = useCallback(async () => {
    if (!id) return
    setLoading(true)
    setErr('')
    try {
      const res = await fetch(\`/api/support/tickets/\${id}\`)
      const json = await res.json()
      const errMsg = getApiError(json)
      if (errMsg) {
        setErr(errMsg)
        return
      }
      setTicket(json.data as TicketDetail)
    } catch {
      setErr(t('loadTicketError'))
    } finally {
      setLoading(false)
    }
  }, [id, t])

  useEffect(() => {
    if (isLoading || !isAuthenticated) return
    void load()
  }, [isLoading, isAuthenticated, load])

  useEffect(() => {
    if (!isStaff || !isAuthenticated) return
    fetch('/api/support/staff')
      .then((r) => r.json())
      .then((json) => {
        if (isApiSuccess(json)) setStaff((json.data as StaffOption[]) ?? [])
      })
      .catch(() => {})
  }, [isStaff, isAuthenticated])

  async function sendReply() {
    if (!reply.trim()) return
    setSaving(true)
    setErr('')
    try {
      const res = await fetch(\`/api/support/tickets/\${id}/messages\`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ body: reply }),
      })
      const json = await res.json()
      const errMsg = getApiError(json)
      if (errMsg) {
        setErr(errMsg)
        return
      }
      setReply('')
      void load()
    } catch {
      setErr(t('sendReplyError'))
    } finally {
      setSaving(false)
    }
  }

  async function patchTicket(body: Record<string, unknown>) {
    setErr('')
    const res = await fetch(\`/api/support/tickets/\${id}\`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    const json = await res.json()
    const errMsg = getApiError(json)
    if (errMsg) {
      setErr(errMsg)
      return
    }
    void load()
  }

  async function updateStatus(newStatus: string) {
    await patchTicket({ status: newStatus })
  }

  const closed = ticket?.status === 'CLOSED' || ticket?.status === 'RESOLVED'

  return (
    <DashboardShell>
      <div className="max-w-2xl mx-auto px-4 py-8" dir={dir}>
        <Link href="/dashboard/support" className="text-slate-500 text-sm hover:text-white">
          ← {t('backToTickets')}
        </Link>

        {loading ? (
          <p className="text-slate-400 mt-6">{t('loading')}</p>
        ) : !ticket ? (
          <p className="text-red-400 mt-6">{err || t('notFound')}</p>
        ) : (
          <>
            <div className="mt-4 mb-6">
              <h1 className="text-xl font-bold text-white">{ticket.subject}</h1>
              <p className="text-slate-400 text-sm mt-1">
                {t(\`categories.\${ticket.category}\`)} · {t(\`statuses.\${ticket.status}\`)} · {t(\`priorities.\${ticket.priority}\`)}
              </p>
              {isStaff && ticket.user && (
                <p className="text-slate-500 text-xs mt-1">
                  @{ticket.user.piUsername ?? ticket.user.email ?? t('userFallback')}
                  {ticket.user.role ? \` · \${ticket.user.role}\` : ''}
                </p>
              )}
            </div>

            {isStaff && (
              <div className="mpi-card p-4 mb-4 space-y-3">
                <div className="flex flex-wrap gap-2">
                  {(closed
                    ? ['OPEN', 'WAITING_SUPPORT']
                    : ['WAITING_USER', 'WAITING_SUPPORT', 'RESOLVED', 'CLOSED']
                  ).map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => void updateStatus(s)}
                      className="px-3 py-1 text-xs rounded-lg border border-slate-700 text-slate-300 hover:border-primary"
                    >
                      {closed ? t('reopenTicket') + ' · ' + t(\`statuses.\${s}\`) : t(\`statuses.\${s}\`)}
                    </button>
                  ))}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="text-xs text-slate-400">
                    {t('priorityLabel')}
                    <select
                      className="mt-1 w-full rounded-lg bg-slate-900 border border-slate-700 text-white px-3 py-2 text-sm"
                      value={ticket.priority}
                      onChange={(e) => void patchTicket({ priority: e.target.value })}
                    >
                      {Object.keys(SUPPORT_PRIORITY_LABELS).map((key) => (
                        <option key={key} value={key}>
                          {t(\`priorities.\${key}\`)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="text-xs text-slate-400">
                    {t('assignedToLabel')}
                    <select
                      className="mt-1 w-full rounded-lg bg-slate-900 border border-slate-700 text-white px-3 py-2 text-sm"
                      value={ticket.assignedTo ?? ''}
                      onChange={(e) => void patchTicket({ assignedTo: e.target.value || null })}
                    >
                      <option value="">{t('unassignedOption')}</option>
                      {staff.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.label}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              </div>
            )}

            <div className="space-y-3 mb-6">
              {ticket.messages.map((m) => (
                <div
                  key={m.id}
                  className={\`p-4 rounded-xl border \${
                    m.isStaffReply
                      ? 'bg-primary/10 border-primary/30 ms-0 me-4'
                      : 'bg-slate-900/80 border-slate-700 me-0 ms-4'
                  }\`}
                >
                  <p className="text-white text-sm whitespace-pre-wrap">{m.body}</p>
                  <p className="text-slate-500 text-xs mt-2">
                    {m.isStaffReply
                      ? t('staffReplyLabel')
                      : m.sender.piUsername
                        ? \`@\${m.sender.piUsername}\`
                        : t('youLabel')}
                    {' · '}
                    {new Date(m.createdAt).toLocaleString(dateLocale)}
                  </p>
                </div>
              ))}
            </div>

            {err && <p className="text-red-400 text-sm mb-3">{err}</p>}

            {closed ? (
              <div className="mpi-card p-4 text-sm text-slate-400 text-center">
                {t('closedNotice')}
              </div>
            ) : (
              <div className="mpi-card p-4 space-y-3">
                <textarea
                  className="w-full rounded-lg bg-slate-900 border border-slate-700 text-white p-3 min-h-[100px]"
                  placeholder={t('replyPlaceholder')}
                  value={reply}
                  onChange={(e) => setReply(e.target.value)}
                />
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void sendReply()}
                  className="px-4 py-2 rounded-lg bg-primary text-white disabled:opacity-50"
                >
                  {saving ? t('sendingBtn') : t('submitBtn')}
                </button>
              </div>
            )}

            {!isStaff && !closed && (
              <button
                type="button"
                onClick={() => void updateStatus('CLOSED')}
                className="mt-4 text-slate-500 text-sm hover:text-white"
              >
                {t('closeTicket')}
              </button>
            )}
          </>
        )}
      </div>
    </DashboardShell>
  )
}
`,
)

console.log(JSON.stringify(stats))
if (stats.warnings.length > 0) {
  process.exitCode = 1
}
