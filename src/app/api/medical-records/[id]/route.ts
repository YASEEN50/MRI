// src/app/api/medical-records/[id]/route.ts
import { NextRequest } from 'next/server'
import { requireAuth } from '@/infrastructure/auth/providers/role-guard'
import { prisma } from '@/lib/prisma'
import { ok, fromAppError, serverError, fail } from '@/lib/api-response'
import { Role } from '@prisma/client'
import { z } from 'zod'
import { canAccessMedicalRecord } from '@/lib/medical-records/access'
import { deleteMedicalRecordFile } from '@/lib/medical-records/storage'
import { canActAsPatient, getClientProfileId } from '@/lib/client/patient-access'
import { writeMedicalRecordAudit } from '@/lib/medical-records/audit'
import { parseClinicalReport } from '@/lib/medical-records/prescription'

const UpdateSchema = z.object({
  title: z.string().min(2).max(200).optional(),
  description: z.string().max(2000).optional(),
  isShared: z.boolean().optional(),
  sharedUntil: z.string().datetime().optional(),
  shareConsent: z.boolean().optional(),
})

function clientIp(req: NextRequest) {
  return req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? null
}

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireAuth()
    if (!auth.success) return fromAppError(auth.error)

    const { id } = await params
    const record = await prisma.medicalRecord.findFirst({
      where: { id, deletedAt: null },
      include: {
        doctor: {
          select: {
            firstName: true,
            lastName: true,
            specialization: true,
            licenseNumber: true,
            address: true,
            city: true,
          },
        },
        client: {
          select: {
            firstName: true,
            lastName: true,
            dateOfBirth: true,
            gender: true,
            bloodType: true,
            allergies: true,
          },
        },
        appointment: {
          select: { scheduledAt: true, type: true },
        },
      },
    })
    if (!record) return fail('السجل غير موجود', { code: 'NOT_FOUND', status: 404 })

    const allowed = await canAccessMedicalRecord(auth.context, record)
    if (!allowed) return fail('غير مصرح', { code: 'FORBIDDEN', status: 403 })

    await writeMedicalRecordAudit({
      actorId: auth.context.userId,
      actorRole: auth.context.role,
      action: 'MEDICAL_RECORD_VIEW',
      recordId: id,
      ip: clientIp(req),
      userAgent: req.headers.get('user-agent'),
    })

    return ok({
      id: record.id,
      type: record.type,
      title: record.title,
      description: record.description,
      clinicalReport: parseClinicalReport(record.description),
      fileUrl: record.fileUrl,
      fileType: record.fileType,
      isShared: record.isShared,
      createdAt: record.createdAt,
      doctor: record.doctor ? `د. ${record.doctor.firstName} ${record.doctor.lastName}` : null,
      doctorDetails: record.doctor
        ? {
            fullName: `د. ${record.doctor.firstName} ${record.doctor.lastName}`,
            specialization: record.doctor.specialization,
            licenseNumber: record.doctor.licenseNumber,
            address: record.doctor.address,
            city: record.doctor.city,
          }
        : null,
      patientDetails: record.client
        ? {
            fullName: `${record.client.firstName} ${record.client.lastName}`,
            dateOfBirth: record.client.dateOfBirth,
            gender: record.client.gender,
            bloodType: record.client.bloodType,
            allergies: record.client.allergies,
          }
        : null,
      appointmentDate: record.appointment?.scheduledAt ?? null,
    })
  } catch (err) {
    console.error('[GET /api/medical-records/[id]]', err)
    return serverError()
  }
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireAuth()
    if (!auth.success) return fromAppError(auth.error)

    const { id } = await params
    const record = await prisma.medicalRecord.findFirst({ where: { id, deletedAt: null } })
    if (!record) return fail('السجل غير موجود', { code: 'NOT_FOUND', status: 404 })

    const myProfileId = await getClientProfileId(auth.context.userId)
    if (!myProfileId || record.clientId !== myProfileId || !canActAsPatient(auth.context.role)) {
      return fail('غير مصرح', { code: 'FORBIDDEN', status: 403 })
    }

    const body = await req.json()
    const parsed = UpdateSchema.safeParse(body)
    if (!parsed.success) return fail('بيانات غير صحيحة', { code: 'BAD_REQUEST', status: 400 })

    if (parsed.data.isShared === true && !parsed.data.shareConsent) {
      return fail('يجب الموافقة على مشاركة السجل الطبي مع الأطباء المعالجين', { code: 'BAD_REQUEST', status: 400 })
    }

    const wasShared = record.isShared
    const willShare = parsed.data.isShared ?? record.isShared

    await prisma.medicalRecord.update({
      where: { id },
      data: {
        ...(parsed.data.title !== undefined && { title: parsed.data.title }),
        ...(parsed.data.description !== undefined && { description: parsed.data.description }),
        ...(parsed.data.isShared !== undefined && { isShared: parsed.data.isShared }),
        ...(parsed.data.sharedUntil !== undefined && { sharedUntil: new Date(parsed.data.sharedUntil) }),
      },
    })

    let action: 'MEDICAL_RECORD_UPDATE' | 'MEDICAL_RECORD_SHARE' | 'MEDICAL_RECORD_UNSHARE' =
      'MEDICAL_RECORD_UPDATE'
    if (!wasShared && willShare) action = 'MEDICAL_RECORD_SHARE'
    if (wasShared && parsed.data.isShared === false) action = 'MEDICAL_RECORD_UNSHARE'

    await writeMedicalRecordAudit({
      actorId: auth.context.userId,
      actorRole: auth.context.role,
      action,
      recordId: id,
      ip: clientIp(req),
      userAgent: req.headers.get('user-agent'),
    })

    return ok({ message: 'تم تحديث السجل' })
  } catch (err) {
    console.error('[PATCH /api/medical-records/[id]]', err)
    return serverError()
  }
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireAuth()
    if (!auth.success) return fromAppError(auth.error)

    const { id } = await params
    const record = await prisma.medicalRecord.findFirst({ where: { id, deletedAt: null } })
    if (!record) return fail('السجل غير موجود', { code: 'NOT_FOUND', status: 404 })

    const myProfileId = await getClientProfileId(auth.context.userId)
    if (!myProfileId || record.clientId !== myProfileId || !canActAsPatient(auth.context.role)) {
      return fail('غير مصرح', { code: 'FORBIDDEN', status: 403 })
    }

    await prisma.medicalRecord.update({ where: { id }, data: { deletedAt: new Date() } })
    if (record.fileUrl) {
      await deleteMedicalRecordFile(record.id, record.fileType)
    }

    await writeMedicalRecordAudit({
      actorId: auth.context.userId,
      actorRole: auth.context.role,
      action: 'MEDICAL_RECORD_DELETE',
      recordId: id,
      ip: clientIp(req),
      userAgent: req.headers.get('user-agent'),
    })

    return ok({ message: 'تم حذف السجل' })
  } catch (err) {
    console.error('[DELETE /api/medical-records/[id]]', err)
    return serverError()
  }
}
