import { NextRequest } from 'next/server'
import { randomUUID } from 'crypto'
import { AppointmentStatus, InstantConsultStatus, RecordType, Role } from '@prisma/client'
import { requireAuth } from '@/infrastructure/auth/providers/role-guard'
import { prisma } from '@/lib/prisma'
import {
  badRequest,
  fromAppError,
  fromZodError,
  notFound,
  ok,
  serverError,
} from '@/lib/api-response'
import { ensureClientProfile } from '@/lib/client/patient-access'
import {
  ClinicalReportInputSchema,
  generateRxNumber,
  parseClinicalReport,
  serializeClinicalReport,
} from '@/lib/medical-records/prescription'
import { writeMedicalRecordAudit } from '@/lib/medical-records/audit'

export const runtime = 'nodejs'

function clientIp(req: NextRequest) {
  return req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? null
}

async function resolveDoctorAndSession(params: {
  userId: string
  appointmentId?: string
  instantConsultId?: string
  chatRoomId?: string
}) {
  const doctor = await prisma.doctorProfile.findUnique({
    where: { userId: params.userId },
    select: { id: true, firstName: true, lastName: true, specialization: true },
  })
  if (!doctor) return { error: 'ملف الطبيب غير موجود' as const }

  let appointmentId = params.appointmentId
  let instantConsultId = params.instantConsultId
  let clientProfileId: string | null = null
  let clientUserId: string | null = null

  if (appointmentId) {
    const appt = await prisma.appointment.findFirst({
      where: {
        id: appointmentId,
        doctorId: doctor.id,
        deletedAt: null,
        status: { in: [AppointmentStatus.CONFIRMED, AppointmentStatus.COMPLETED] },
      },
      select: { id: true, clientId: true },
    })
    if (!appt) return { error: 'الموعد غير موجود أو غير مؤكد' as const }
    clientUserId = appt.clientId
  } else if (instantConsultId) {
    const consult = await prisma.instantConsultRequest.findFirst({
      where: {
        id: instantConsultId,
        doctorId: doctor.id,
        status: { in: [InstantConsultStatus.ACCEPTED, InstantConsultStatus.COMPLETED] },
      },
      include: { client: { select: { id: true, userId: true } } },
    })
    if (!consult) return { error: 'الاستشارة الفورية غير موجودة أو غير نشطة' as const }
    clientProfileId = consult.client.id
    clientUserId = consult.client.userId
  } else if (params.chatRoomId) {
    const room = await prisma.chatRoom.findFirst({
      where: { id: params.chatRoomId, doctorId: doctor.id },
      select: { id: true, appointmentId: true, clientId: true },
    })
    if (!room) return { error: 'غرفة المحادثة غير موجودة' as const }
    clientProfileId = room.clientId
    const cp = await prisma.clientProfile.findUnique({
      where: { id: room.clientId },
      select: { userId: true },
    })
    if (!cp) return { error: 'ملف المريض غير موجود' as const }
    clientUserId = cp.userId
    if (room.appointmentId) {
      appointmentId = room.appointmentId
    } else {
      const consult = await prisma.instantConsultRequest.findFirst({
        where: { chatRoomId: room.id, doctorId: doctor.id },
        select: { id: true },
      })
      if (consult) instantConsultId = consult.id
    }
  } else {
    return { error: 'يجب تحديد الموعد أو الاستشارة أو المحادثة' as const }
  }

  if (!clientProfileId && clientUserId) {
    const profile = await ensureClientProfile(clientUserId)
    clientProfileId = profile.id
  }

  if (!clientProfileId || !clientUserId) {
    return { error: 'تعذر تحديد بيانات المريض' as const }
  }

  return { doctor, appointmentId, instantConsultId, clientProfileId, clientUserId }
}

export async function GET(req: NextRequest) {
  try {
    const auth = await requireAuth({ roles: [Role.DOCTOR] })
    if (!auth.success) return fromAppError(auth.error)

    const appointmentId = req.nextUrl.searchParams.get('appointmentId') ?? undefined
    const instantConsultId = req.nextUrl.searchParams.get('instantConsultId') ?? undefined
    const chatRoomId = req.nextUrl.searchParams.get('chatRoomId') ?? undefined

    const resolved = await resolveDoctorAndSession({
      userId: auth.context.userId,
      appointmentId,
      instantConsultId,
      chatRoomId,
    })
    if ('error' in resolved) return notFound(resolved.error)

    let record = resolved.appointmentId
      ? await prisma.medicalRecord.findFirst({
          where: {
            appointmentId: resolved.appointmentId,
            doctorId: resolved.doctor.id,
            type: { in: [RecordType.PRESCRIPTION, RecordType.DIAGNOSIS] },
            deletedAt: null,
          },
          orderBy: { createdAt: 'desc' },
        })
      : null

    if (!record && resolved.instantConsultId) {
      const candidates = await prisma.medicalRecord.findMany({
        where: {
          clientId: resolved.clientProfileId,
          doctorId: resolved.doctor.id,
          deletedAt: null,
        },
        orderBy: { createdAt: 'desc' },
        take: 15,
      })
      record =
        candidates.find(
          (r: { description: string | null }) =>
            parseClinicalReport(r.description)?.instantConsultId === resolved.instantConsultId,
        ) ?? null
    }

    if (!record) return ok(null)

    return ok({
      id: record.id,
      type: record.type,
      title: record.title,
      clinicalReport: parseClinicalReport(record.description),
      updatedAt: record.updatedAt,
    })
  } catch (err) {
    console.error('[GET /api/doctor/prescriptions]', err)
    return serverError()
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAuth({ roles: [Role.DOCTOR] })
    if (!auth.success) return fromAppError(auth.error)

    const body = await req.json()
    const parsed = ClinicalReportInputSchema.safeParse(body)
    if (!parsed.success) return fromZodError(parsed.error)

    const input = parsed.data
    const resolved = await resolveDoctorAndSession({
      userId: auth.context.userId,
      appointmentId: input.appointmentId,
      instantConsultId: input.instantConsultId,
      chatRoomId: input.chatRoomId,
    })
    if ('error' in resolved) return badRequest(resolved.error)

    const hasMeds = input.medications.length > 0
    const recordType: RecordType = hasMeds ? RecordType.PRESCRIPTION : RecordType.DIAGNOSIS
    const defaultTitle = hasMeds
      ? `وصفة طبية وتقرير معاينة — ${input.diagnosis}`
      : `تقرير معاينة طبية — ${input.diagnosis}`
    const title = (input.title?.trim() || defaultTitle).slice(0, 200)

    let existing = resolved.appointmentId
      ? await prisma.medicalRecord.findFirst({
          where: {
            appointmentId: resolved.appointmentId,
            doctorId: resolved.doctor.id,
            type: { in: [RecordType.PRESCRIPTION, RecordType.DIAGNOSIS] },
            deletedAt: null,
          },
          orderBy: { createdAt: 'desc' },
        })
      : null

    if (existing && existing.doctorId && existing.doctorId !== resolved.doctor.id) {
      return badRequest('يوجد سجل طبي مرتبط بهذا الموعد من طبيب آخر')
    }

    if (!existing && resolved.instantConsultId) {
      const candidates = await prisma.medicalRecord.findMany({
        where: {
          clientId: resolved.clientProfileId,
          doctorId: resolved.doctor.id,
          deletedAt: null,
        },
        orderBy: { createdAt: 'desc' },
        take: 15,
      })
      existing =
        candidates.find(
          (r: { description: string | null }) =>
            parseClinicalReport(r.description)?.instantConsultId === resolved.instantConsultId,
        ) ?? null
    }

    const recordId = existing?.id ?? randomUUID()
    const existingPayload = existing ? parseClinicalReport(existing.description) : null
    const nowIso = new Date().toISOString()
    const payload = {
      __v: 1 as const,
      kind: 'CLINICAL_REPORT' as const,
      rxNumber: existingPayload?.rxNumber ?? generateRxNumber(recordId),
      diagnosis: input.diagnosis,
      report: input.report ?? '',
      medications: input.medications,
      ...(resolved.instantConsultId ? { instantConsultId: resolved.instantConsultId } : {}),
      ...(input.followUpNote ? { followUpNote: input.followUpNote } : {}),
      issuedAt: existingPayload?.issuedAt ?? nowIso,
    }
    const serialized = serializeClinicalReport(payload)

    const record = existing
      ? await prisma.medicalRecord.update({
          where: { id: existing.id },
          data: {
            doctorId: resolved.doctor.id,
            clientId: resolved.clientProfileId,
            type: recordType,
            title,
            description: serialized,
            isShared: true,
            deletedAt: null,
          },
        })
      : await prisma.medicalRecord.create({
          data: {
            id: recordId,
            clientId: resolved.clientProfileId,
            doctorId: resolved.doctor.id,
            appointmentId: resolved.appointmentId,
            type: recordType,
            title,
            description: serialized,
            isShared: true,
          },
        })

    if (resolved.appointmentId) {
      const summary = input.report
        ? `${input.diagnosis} — ${input.report}`.slice(0, 1500)
        : input.diagnosis
      await prisma.appointment.update({
        where: { id: resolved.appointmentId },
        data: { doctorNotes: summary },
      }).catch(() => {})
    }

    await writeMedicalRecordAudit({
      actorId: auth.context.userId,
      actorRole: auth.context.role,
      action: existing ? 'MEDICAL_RECORD_UPDATE' : 'MEDICAL_RECORD_CREATE',
      recordId: record.id,
      payload: {
        prescription: hasMeds,
        medicationsCount: input.medications.length,
        rxNumber: payload.rxNumber,
      },
      ip: clientIp(req),
      userAgent: req.headers.get('user-agent'),
    })

    const doctorFullName = `د. ${resolved.doctor.firstName} ${resolved.doctor.lastName}`
    await prisma.notification.create({
      data: {
        userId: resolved.clientUserId,
        title: hasMeds ? '💊 وصفة طبية وتقرير معاينة جديد' : '📋 تقرير معاينة طبية جديد',
        body: `أصدر ${doctorFullName} ${
          hasMeds ? 'تقرير المعاينة ووصفة الأدوية' : 'تقرير المعاينة الطبية'
        } (${payload.rxNumber}). يمكنك عرضها وطباعتها للصيدلاني من سجلك الطبي.`,
        type: 'MEDICAL_RECORD_ISSUED',
        data: {
          recordId: record.id,
          appointmentId: resolved.appointmentId ?? null,
          instantConsultId: resolved.instantConsultId ?? null,
          actionPath: `/dashboard/client/medical-records?rx=${record.id}`,
        },
      },
    }).catch(() => {})

    return ok({
      id: record.id,
      rxNumber: payload.rxNumber,
      type: record.type,
      clinicalReport: payload,
      updated: !!existing,
    })
  } catch (err) {
    console.error('[POST /api/doctor/prescriptions]', err)
    return serverError()
  }
}
