import { NextRequest } from 'next/server'
import { randomUUID } from 'crypto'
import { LabOrderStatus, Prisma, RecordType, Role } from '@prisma/client'
import { requireAuth } from '@/infrastructure/auth/providers/role-guard'
import { prisma } from '@/lib/prisma'
import {
  badRequest,
  forbidden,
  fromAppError,
  notFound,
  ok,
  serverError,
} from '@/lib/api-response'
import { validateFileBuffer } from '@/lib/verification/file-validator'
import type { AllowedMimeType } from '@/core/interfaces/services/file-storage.interface'
import {
  deleteMedicalRecordFile,
  medicalRecordFileUrl,
  saveMedicalRecordFile,
} from '@/lib/medical-records/storage'
import { writeMedicalRecordAudit } from '@/lib/medical-records/audit'
import { canFacilityUploadLabResult, canPatientUploadLabResult } from '@/lib/labs/orders'
import { dispatchWebPushForMany } from '@/lib/notifications/web-push'

export const runtime = 'nodejs'
export const maxDuration = 30

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  let savedRecordId: string | null = null
  let savedMime: AllowedMimeType | null = null

  try {
    const auth = await requireAuth()
    if (!auth.success) return fromAppError(auth.error)
    const { id } = await params
    const { userId, role } = auth.context

    const order = await prisma.labOrder.findUnique({
      where: { id },
      include: {
        doctor: { select: { id: true, userId: true, firstName: true, lastName: true } },
        client: { select: { id: true, userId: true, firstName: true, lastName: true } },
        facility: { select: { id: true, userId: true, name: true, approvalStatus: true } },
      },
    })
    if (!order) return notFound('Lab order not found')

    const isAssignedLab =
      role === Role.FACILITY &&
      order.facility?.userId === userId &&
      order.facility.approvalStatus === 'APPROVED'
    const isPatient = order.client.userId === userId
    const isAdmin = role === Role.ADMIN || role === Role.OWNER

    if (!isAssignedLab && !isPatient && !isAdmin) {
      return forbidden('Only the assigned lab or patient can upload results')
    }

    if (isAssignedLab || isAdmin) {
      if (!canFacilityUploadLabResult(order.status)) {
        return badRequest('Lab order cannot accept results in its current status')
      }
    } else if (!canPatientUploadLabResult(order.status)) {
      return badRequest('Results have already been uploaded for this order')
    }

    const formData = await req.formData()
    const file = formData.get('file')
    if (!(file instanceof File)) {
      return badRequest('Result file (PDF, JPG, or PNG) is required')
    }

    const buffer = Buffer.from(await file.arrayBuffer())
    const validation = validateFileBuffer(buffer)
    if (!validation.valid || !validation.mimeType) {
      return badRequest(validation.error ?? 'Invalid file format')
    }
    const mimeType = validation.mimeType as AllowedMimeType

    const rawRecordType = String(formData.get('recordType') ?? 'LAB_RESULT').trim().toUpperCase()
    const recordType =
      rawRecordType === 'RADIOLOGY_REPORT' ? RecordType.RADIOLOGY_REPORT : RecordType.LAB_RESULT
    const labNotes = String(formData.get('labNotes') ?? '').trim().slice(0, 2000)
    const customTitle = String(formData.get('title') ?? '').trim().slice(0, 200)
    const title = customTitle || `${order.orderCode} — ${order.tests.slice(0, 3).join(', ')}`.slice(0, 200)
    const descriptionParts: string[] = []
    if (order.tests.length > 0) descriptionParts.push(`Tests: ${order.tests.join(', ')}`)
    if (isAssignedLab && order.facility) descriptionParts.push(`Lab: ${order.facility.name}`)
    if (labNotes) descriptionParts.push(labNotes)

    const recordId = randomUUID()
    await saveMedicalRecordFile(recordId, buffer, mimeType)
    savedRecordId = recordId
    savedMime = mimeType

    const record = await prisma.$transaction(async (tx) => {
      const createdRecord = await tx.medicalRecord.create({
        data: {
          id: recordId,
          clientId: order.client.id,
          doctorId: order.doctor.id,
          type: recordType,
          title,
          description: descriptionParts.join('\n') || null,
          fileUrl: medicalRecordFileUrl(recordId),
          fileType: mimeType,
          isShared: true,
        },
        select: {
          id: true,
          type: true,
          title: true,
          fileUrl: true,
          fileType: true,
          createdAt: true,
        },
      })

      await tx.labOrder.update({
        where: { id: order.id },
        data: {
          status: LabOrderStatus.RESULT_UPLOADED,
          resultRecordId: createdRecord.id,
          resultUploadedAt: new Date(),
          ...(labNotes ? { labNotes } : {}),
        },
      })

      return createdRecord
    })

    await writeMedicalRecordAudit({
      actorId: userId,
      actorRole: role,
      action: 'MEDICAL_RECORD_CREATE',
      recordId: record.id,
      payload: {
        source: 'lab_order_result',
        labOrderId: order.id,
        orderCode: order.orderCode,
        uploadedByFacilityId: isAssignedLab ? order.facility?.id : null,
      },
      ip: req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? null,
      userAgent: req.headers.get('user-agent'),
    })

    const notifications: Array<{
      userId: string
      title: string
      body: string
      type: string
      data: Prisma.InputJsonValue
    }> = [
      {
        userId: order.doctor.userId,
        title: 'وصول نتيجة فحص من المختبر',
        body: `تم رفع نتيجة الطلب ${order.orderCode} للمريض ${order.client.firstName} ${order.client.lastName}`,
        type: 'LAB_RESULT_UPLOADED',
        data: { orderId: order.id, orderCode: order.orderCode, recordId: record.id },
      },
    ]

    if (!isPatient) {
      notifications.push({
        userId: order.client.userId,
        title: 'نتيجة تحاليلك جاهزة',
        body: `أضاف ${order.facility?.name ?? 'المختبر'} نتيجة الطلب ${order.orderCode} إلى سجلك الطبي`,
        type: 'LAB_RESULT_UPLOADED',
        data: { orderId: order.id, orderCode: order.orderCode, recordId: record.id },
      })
    }

    await prisma.notification.createMany({ data: notifications })
    void dispatchWebPushForMany(prisma, notifications)

    return ok({ orderId: order.id, status: LabOrderStatus.RESULT_UPLOADED, record })
  } catch (err) {
    if (savedRecordId) {
      await deleteMedicalRecordFile(savedRecordId, savedMime).catch(() => {})
    }
    console.error('[POST /api/lab-orders/[id]/result]', err)
    return serverError()
  }
}
