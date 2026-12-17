// src/app/api/support/tickets/[id]/route.ts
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
