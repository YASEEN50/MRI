import { NextRequest } from 'next/server'
import { ApprovalStatus, LabOrderStatus, Prisma, Role } from '@prisma/client'
import { z } from 'zod'
import { requireAuth } from '@/infrastructure/auth/providers/role-guard'
import { prisma } from '@/lib/prisma'
import {
  badRequest,
  forbidden,
  fromAppError,
  fromZodError,
  notFound,
  ok,
  serverError,
} from '@/lib/api-response'
import { canTransitionLabOrder, isDiagnosticFacilityType } from '@/lib/labs/orders'
import { dispatchWebPushForMany } from '@/lib/notifications/web-push'

export const runtime = 'nodejs'

const PatchLabOrderSchema = z.object({
  status: z.nativeEnum(LabOrderStatus).optional(),
  labNotes: z.string().trim().max(2000).optional(),
  cancelledReason: z.string().trim().max(500).optional(),
  facilityId: z.string().uuid().optional().nullable(),
})

async function canViewOrder(
  userId: string,
  role: Role,
  order: { doctor: { userId: string }; client: { userId: string }; facility: { userId: string } | null },
): Promise<boolean> {
  if (role === Role.ADMIN || role === Role.OWNER) return true
  if (order.doctor.userId === userId) return true
  if (order.client.userId === userId) return true
  if (order.facility?.userId === userId) return true
  return false
}

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const auth = await requireAuth()
    if (!auth.success) return fromAppError(auth.error)
    const { id } = await params

    const order = await prisma.labOrder.findUnique({
      where: { id },
      include: {
        doctor: { select: { id: true, userId: true, firstName: true, lastName: true, specialization: true, city: true } },
        client: { select: { id: true, userId: true, firstName: true, lastName: true, city: true, country: true } },
        facility: { select: { id: true, userId: true, name: true, type: true, country: true, city: true, address: true, phone: true } },
        resultRecord: { select: { id: true, type: true, title: true, fileUrl: true, fileType: true, createdAt: true } },
      },
    })
    if (!order) return notFound('Lab order not found')
    if (!(await canViewOrder(auth.context.userId, auth.context.role, order))) {
      return forbidden()
    }
    return ok(order)
  } catch (err) {
    console.error('[GET /api/lab-orders/[id]]', err)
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

    const body = await req.json().catch(() => null)
    if (body === null) return badRequest('Invalid JSON')
    const parsed = PatchLabOrderSchema.safeParse(body)
    if (!parsed.success) return fromZodError(parsed.error)

    const existing = await prisma.labOrder.findUnique({
      where: { id },
      include: {
        doctor: { select: { id: true, userId: true } },
        client: { select: { id: true, userId: true } },
        facility: { select: { id: true, userId: true, name: true } },
      },
    })
    if (!existing) return notFound('Lab order not found')

    const { userId, role } = auth.context
    if (!(await canViewOrder(userId, role, existing))) return forbidden()

    const updateData: Prisma.LabOrderUncheckedUpdateInput = {}
    const notifications: Array<{
      userId: string
      title: string
      body: string
      type: string
      data: Prisma.InputJsonValue
    }> = []

    if (parsed.data.facilityId !== undefined && parsed.data.facilityId !== existing.facilityId) {
      const canReassign =
        role === Role.ADMIN ||
        role === Role.OWNER ||
        existing.doctor.userId === userId ||
        existing.client.userId === userId
      if (!canReassign || existing.status !== LabOrderStatus.ORDERED) {
        return badRequest('Cannot change lab facility after order is accepted')
      }
      if (parsed.data.facilityId === null) {
        updateData.facilityId = null
      } else {
        const fac = await prisma.facilityProfile.findFirst({
          where: {
            id: parsed.data.facilityId,
            deletedAt: null,
            approvalStatus: ApprovalStatus.APPROVED,
          },
          select: { id: true, userId: true, type: true, name: true },
        })
        if (!fac || !isDiagnosticFacilityType(fac.type)) {
          return badRequest('Selected facility is unavailable for lab orders')
        }
        updateData.facilityId = fac.id
        notifications.push({
          userId: fac.userId,
          title: 'طلب تحاليل جديد للمختبر',
          body: `تم توجيه الطلب ${existing.orderCode} إلى مختبركم`,
          type: 'LAB_ORDER_RECEIVED',
          data: { orderId: existing.id, orderCode: existing.orderCode },
        })
      }
    }

    if (parsed.data.labNotes !== undefined) {
      if (role !== Role.FACILITY && role !== Role.ADMIN && role !== Role.OWNER) {
        return forbidden('Only the lab can update lab notes')
      }
      updateData.labNotes = parsed.data.labNotes || null
    }

    if (parsed.data.status && parsed.data.status !== existing.status) {
      const effectiveRole =
        role === Role.FACILITY && existing.facility?.userId === userId
          ? Role.FACILITY
          : role === Role.DOCTOR && existing.doctor.userId === userId
            ? Role.DOCTOR
            : existing.client.userId === userId && role !== Role.ADMIN && role !== Role.OWNER
              ? Role.CLIENT
              : role
      if (!canTransitionLabOrder(existing.status, parsed.data.status, effectiveRole)) {
        return badRequest('Invalid status transition for this role')
      }
      updateData.status = parsed.data.status
      if (parsed.data.status === LabOrderStatus.REVIEWED) {
        updateData.reviewedAt = new Date()
      }
      if (parsed.data.status === LabOrderStatus.CANCELLED) {
        updateData.cancelledReason = parsed.data.cancelledReason || null
      }

      const targetUsers = new Set<string>()
      if (existing.doctor.userId !== userId) targetUsers.add(existing.doctor.userId)
      if (existing.client.userId !== userId) targetUsers.add(existing.client.userId)
      if (existing.facility?.userId && existing.facility.userId !== userId) {
        targetUsers.add(existing.facility.userId)
      }
      for (const targetUserId of targetUsers) {
        notifications.push({
          userId: targetUserId,
          title: 'تحديث حالة طلب التحاليل',
          body: `تم تحديث الطلب ${existing.orderCode} إلى ${parsed.data.status}`,
          type: 'LAB_ORDER_STATUS',
          data: { orderId: existing.id, orderCode: existing.orderCode, status: parsed.data.status },
        })
      }
    }

    if (Object.keys(updateData).length === 0) {
      return badRequest('No changes provided')
    }

    const updated = await prisma.labOrder.update({
      where: { id: existing.id },
      data: updateData,
      include: {
        doctor: { select: { id: true, userId: true, firstName: true, lastName: true, specialization: true, city: true } },
        client: { select: { id: true, userId: true, firstName: true, lastName: true, city: true, country: true } },
        facility: { select: { id: true, userId: true, name: true, type: true, country: true, city: true, address: true, phone: true } },
        resultRecord: { select: { id: true, type: true, title: true, fileUrl: true, fileType: true, createdAt: true } },
      },
    })

    if (notifications.length > 0) {
      await prisma.notification.createMany({ data: notifications })
      void dispatchWebPushForMany(prisma, notifications)
    }

    return ok(updated)
  } catch (err) {
    console.error('[PATCH /api/lab-orders/[id]]', err)
    return serverError()
  }
}
