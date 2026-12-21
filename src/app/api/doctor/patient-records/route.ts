import { NextRequest } from 'next/server'
import { AppointmentStatus, InstantConsultStatus, Role } from '@prisma/client'
import { requireAuth } from '@/infrastructure/auth/providers/role-guard'
import { prisma } from '@/lib/prisma'
import { badRequest, fromAppError, ok, serverError } from '@/lib/api-response'
import { ensureClientProfile } from '@/lib/client/patient-access'
import { parseClinicalReport } from '@/lib/medical-records/prescription'
import { writeMedicalRecordAudit } from '@/lib/medical-records/audit'

export const runtime = 'nodejs'

function clientIp(req: NextRequest) {
  return req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? null
}

export async function GET(req: NextRequest) {
  try {
    const auth = await requireAuth({ roles: [Role.DOCTOR] })
    if (!auth.success) return fromAppError(auth.error)

    const doctor = await prisma.doctorProfile.findUnique({
      where: { userId: auth.context.userId },
      select: { id: true },
    })
    if (!doctor) return badRequest('ملف الطبيب غير موجود')

    const appointmentId = req.nextUrl.searchParams.get('appointmentId') ?? undefined
    const instantConsultId = req.nextUrl.searchParams.get('instantConsultId') ?? undefined
    const chatRoomId = req.nextUrl.searchParams.get('chatRoomId') ?? undefined

    let clientProfileId: string | null = null

    if (appointmentId) {
      const appt = await prisma.appointment.findFirst({
        where: {
          id: appointmentId,
          doctorId: doctor.id,
          deletedAt: null,
          status: { in: [AppointmentStatus.CONFIRMED, AppointmentStatus.COMPLETED] },
        },
        select: { clientId: true },
      })
      if (!appt) return badRequest('الموعد غير موجود أو غير مصرح')
      const profile = await ensureClientProfile(appt.clientId)
      clientProfileId = profile.id
    } else if (instantConsultId) {
      const consult = await prisma.instantConsultRequest.findFirst({
        where: {
          id: instantConsultId,
          doctorId: doctor.id,
          status: { in: [InstantConsultStatus.ACCEPTED, InstantConsultStatus.COMPLETED] },
        },
        select: { clientId: true },
      })
      if (!consult) return badRequest('الاستشارة الفورية غير موجودة أو غير مصرح')
      clientProfileId = consult.clientId
    } else if (chatRoomId) {
      const room = await prisma.chatRoom.findFirst({
        where: { id: chatRoomId, doctorId: doctor.id },
        select: { clientId: true },
      })
      if (!room) return badRequest('غرفة المحادثة غير موجودة أو غير مصرح')
      clientProfileId = room.clientId
    } else {
      return badRequest('يجب تحديد الموعد أو الاستشارة أو المحادثة')
    }

    if (!clientProfileId) return badRequest('غير موجود')
    const patient = await prisma.clientProfile.findUnique({
      where: { id: clientProfileId },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        dateOfBirth: true,
        gender: true,
        bloodType: true,
        allergies: true,
        chronicDiseases: true,
      },
    })
    if (!patient) return badRequest('ملف المريض غير موجود')

    const now = new Date()
    const records = await prisma.medicalRecord.findMany({
      where: {
        clientId: patient.id,
        deletedAt: null,
        OR: [
          { doctorId: doctor.id },
          {
            isShared: true,
            OR: [{ sharedUntil: null }, { sharedUntil: { gt: now } }],
          },
        ],
      },
      orderBy: { createdAt: 'desc' },
      take: 60,
      include: {
        doctor: {
          select: {
            firstName: true,
            lastName: true,
            specialization: true,
            licenseNumber: true,
            city: true,
            address: true,
          },
        },
      },
    })

    if (records.length > 0) {
      await writeMedicalRecordAudit({
        actorId: auth.context.userId,
        actorRole: auth.context.role,
        action: 'MEDICAL_RECORD_LIST',
        recordId: records[0].id,
        payload: { scope: 'doctor_patient_file', count: records.length },
        ip: clientIp(req),
        userAgent: req.headers.get('user-agent'),
      })
    }

    const fullName = `${patient.firstName} ${patient.lastName}`.trim()
    return ok({
      patient: {
        id: patient.id,
        fullName,
        dateOfBirth: patient.dateOfBirth,
        gender: patient.gender,
        bloodType: patient.bloodType,
        allergies: patient.allergies,
        chronicDiseases: patient.chronicDiseases,
      },
      records: records.map(
        (r: {
          id: string
          type: string
          title: string
          description: string | null
          fileUrl: string | null
          fileType: string | null
          isShared: boolean
          createdAt: Date
          doctorId: string | null
          doctor: {
            firstName: string
            lastName: string
            specialization: string
            licenseNumber: string
            city: string | null
            address: string | null
          } | null
        }) => ({
          id: r.id,
          type: r.type,
          title: r.title,
          description: r.description,
          clinicalReport: parseClinicalReport(r.description),
          fileUrl: r.fileUrl,
          fileType: r.fileType,
          isShared: r.isShared,
          isMine: r.doctorId === doctor.id,
          createdAt: r.createdAt,
          doctor: r.doctor ? `د. ${r.doctor.firstName} ${r.doctor.lastName}` : null,
          doctorSpecialty: r.doctor?.specialization ?? null,
          doctorLicense: r.doctor?.licenseNumber ?? null,
          doctorCity: r.doctor?.city ?? null,
          doctorAddress: r.doctor?.address ?? null,
          patientName: fullName,
          patientAllergies: patient.allergies,
          patientBloodType: patient.bloodType,
        }),
      ),
    })
  } catch (err) {
    console.error('[GET /api/doctor/patient-records]', err)
    return serverError()
  }
}
