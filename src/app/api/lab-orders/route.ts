import { NextRequest } from 'next/server'
import { randomUUID } from 'crypto'
import { ApprovalStatus, LabOrderPriority, LabOrderStatus, Prisma, Role } from '@prisma/client'
import { z } from 'zod'
import { requireAuth } from '@/infrastructure/auth/providers/role-guard'
import { prisma } from '@/lib/prisma'
import {
  badRequest,
  created,
  fromAppError,
  fromZodError,
  notFound,
  ok,
  serverError,
} from '@/lib/api-response'
import { canActAsPatient, ensureClientProfile, getClientProfileId } from '@/lib/client/patient-access'
import { assertDoctorPatientRelationship, validateAppointmentForMedicalRecord } from '@/lib/medical-records/access'
import { generateLabOrderCode, isDiagnosticFacilityType, normalizeLabTests } from '@/lib/labs/orders'
import { dispatchWebPushForMany } from '@/lib/notifications/web-push'

export const runtime = 'nodejs'

const CreateLabOrderSchema = z.object({
  clientUserId: z.string().uuid(),
  facilityId: z.string().uuid().optional().nullable(),
  appointmentId: z.string().uuid().optional().nullable(),
  tests: z.array(z.string().min(1).max(120)).min(1).max(20),
  clinicalNotes: z.string().trim().max(2000).optional(),
  priority: z.nativeEnum(LabOrderPriority).default(LabOrderPriority.ROUTINE),
  dueDate: z.string().datetime().optional().nullable(),
})

const ORDER_INCLUDE = {
  doctor: {
    select: {
      id: true,
      userId: true,
      firstName: true,
      lastName: true,
      specialization: true,
      city: true,
    },
  },
  client: {
    select: {
      id: true,
      userId: true,
      firstName: true,
      lastName: true,
      city: true,
      country: true,
    },
  },
  facility: {
    select: {
      id: true,
      userId: true,
      name: true,
      type: true,
      country: true,
      city: true,
      address: true,
      phone: true,
    },
  },
  resultRecord: {
    select: {
      id: true,
      type: true,
      title: true,
      fileUrl: true,
      fileType: true,
      createdAt: true,
    },
  },
} satisfies Prisma.LabOrderInclude

export async function GET(req: NextRequest) {
  try {
    const auth = await requireAuth()
    if (!auth.success) return fromAppError(auth.error)

    const { userId, role } = auth.context
    const statusParam = req.nextUrl.searchParams.get('status')?.trim().toUpperCase() || ''
    const asPatient = req.nextUrl.searchParams.get('as') === 'patient'
    const scopeAll = req.nextUrl.searchParams.get('scope') === 'all'

    const where: Prisma.LabOrderWhereInput = {}
    if (statusParam && Object.values(LabOrderStatus).includes(statusParam as LabOrderStatus)) {
      where.status = statusParam as LabOrderStatus
    }

    if (asPatient && canActAsPatient(role)) {
      const clientProfileId = await getClientProfileId(userId)
      if (!clientProfileId) return ok([])
      where.clientId = clientProfileId
    } else if (role === Role.DOCTOR) {
      const doctor = await prisma.doctorProfile.findUnique({ where: { userId }, select: { id: true } })
      if (!doctor) return ok([])
      where.doctorId = doctor.id
    } else if (role === Role.FACILITY) {
      const facility = await prisma.facilityProfile.findUnique({ where: { userId }, select: { id: true } })
      if (!facility) return ok([])
      where.facilityId = facility.id
    } else if (canActAsPatient(role) && (role === Role.CLIENT || !scopeAll)) {
      const clientProfileId = await getClientProfileId(userId)
      if (!clientProfileId) return ok([])
      where.clientId = clientProfileId
    } else if ((role === Role.ADMIN || role === Role.OWNER) && scopeAll) {
      // Platform overview
    } else {
      return ok([])
    }

    const orders = await prisma.labOrder.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: ORDER_INCLUDE,
    })

    return ok(orders)
  } catch (err) {
    console.error('[GET /api/lab-orders]', err)
    return serverError()
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAuth({ roles: [Role.DOCTOR], requireApproved: true })
    if (!auth.success) return fromAppError(auth.error)

    const body = await req.json().catch(() => null)
    if (body === null) return badRequest('Invalid JSON')
    const parsed = CreateLabOrderSchema.safeParse(body)
    if (!parsed.success) return fromZodError(parsed.error)

    const tests = normalizeLabTests(parsed.data.tests)
    if (tests.length === 0) return badRequest('At least one lab test is required')

    const doctor = await prisma.doctorProfile.findUnique({
      where: { userId: auth.context.userId },
      select: { id: true, firstName: true, lastName: true },
    })
    if (!doctor) return notFound('Doctor profile not found')

    const clientUser = await prisma.user.findUnique({
      where: { id: parsed.data.clientUserId },
      select: { id: true },
    })
    if (!clientUser) return notFound('Patient not found')

    const clientProfile = await ensureClientProfile(clientUser.id)
    const hasRelationship = await assertDoctorPatientRelationship(doctor.id, clientProfile.id)
    if (!hasRelationship) {
      return badRequest('No confirmed appointment or active consultation with this patient')
    }

    if (parsed.data.appointmentId) {
      const validAppt = await validateAppointmentForMedicalRecord({
        appointmentId: parsed.data.appointmentId,
        doctorProfileId: doctor.id,
        clientProfileId: clientProfile.id,
      })
      if (!validAppt) return badRequest('Invalid appointment for this patient')
    }

    let facility: { id: string; userId: string; name: string } | null = null
    if (parsed.data.facilityId) {
      const found = await prisma.facilityProfile.findFirst({
        where: {
          id: parsed.data.facilityId,
          deletedAt: null,
          approvalStatus: ApprovalStatus.APPROVED,
        },
        select: { id: true, userId: true, name: true, type: true },
      })
      if (!found) return notFound('Selected lab facility not found or not approved')
      if (!isDiagnosticFacilityType(found.type)) {
        return badRequest('Selected facility cannot receive lab orders')
      }
      facility = { id: found.id, userId: found.userId, name: found.name }
    }

    const orderId = randomUUID()
    const orderCode = generateLabOrderCode(orderId)

    const order = await prisma.labOrder.create({
      data: {
        id: orderId,
        orderCode,
        doctorId: doctor.id,
        clientId: clientProfile.id,
        facilityId: facility?.id ?? null,
        appointmentId: parsed.data.appointmentId ?? null,
        tests,
        clinicalNotes: parsed.data.clinicalNotes || null,
        priority: parsed.data.priority,
        dueDate: parsed.data.dueDate ? new Date(parsed.data.dueDate) : null,
      },
      include: ORDER_INCLUDE,
    })

    const notificationsToPush: Array<{
      userId: string
      title: string
      body: string
      type: string
      data: Prisma.InputJsonValue
    }> = [
      {
        userId: clientUser.id,
        title: 'طلب فحوصات طبية جديد',
        body: `طلب د. ${doctor.firstName} ${doctor.lastName} إجراء: ${tests.slice(0, 3).join('، ')}`,
        type: 'LAB_ORDER_CREATED',
        data: { orderId: order.id, orderCode: order.orderCode },
      },
    ]

    if (facility) {
      notificationsToPush.push({
        userId: facility.userId,
        title: 'طلب تحاليل جديد للمختبر',
        body: `رمز الطلب ${order.orderCode} — ${tests.slice(0, 3).join('، ')}`,
        type: 'LAB_ORDER_RECEIVED',
        data: { orderId: order.id, orderCode: order.orderCode },
      })
    }

    await prisma.notification.createMany({ data: notificationsToPush })
    void dispatchWebPushForMany(prisma, notificationsToPush)

    return created(order)
  } catch (err) {
    console.error('[POST /api/lab-orders]', err)
    return serverError()
  }
}
