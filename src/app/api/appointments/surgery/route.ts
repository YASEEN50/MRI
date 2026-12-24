import { NextRequest } from 'next/server'
import {
  AppointmentPurpose,
  AppointmentStatus,
  AppointmentType,
  Role,
  TravelReadinessStatus,
} from '@prisma/client'
import { z } from 'zod'
import { requireAuth } from '@/infrastructure/auth/providers/role-guard'
import { prisma } from '@/lib/prisma'
import {
  badRequest,
  created,
  fail,
  forbidden,
  fromAppError,
  fromZodError,
  serverError,
} from '@/lib/api-response'
import { getClientProfileId } from '@/lib/client/patient-access'
import { assertDoctorPatientRelationship } from '@/lib/medical-records/access'
import { createAppointmentWithConflictGuard } from '@/lib/appointments/booking'
import { SLOT_TAKEN_CODE, isSlotTakenError } from '@/lib/appointments/booking-rules'
import { cleanOptionalText } from '@/lib/appointments/surgery'
import { createRemindersForAppointment } from '@/lib/cron/reminders.service'
import { dispatchWebPushForMany } from '@/lib/notifications/web-push'

export const runtime = 'nodejs'

const ScheduleSurgerySchema = z.object({
  clientUserId:       z.string().uuid(),
  scheduledAt:        z.string().datetime(),
  duration:           z.number().int().min(30).max(480).default(120),
  facilityId:         z.string().uuid().optional().nullable(),
  doctorId:           z.string().uuid().optional().nullable(),
  procedureName:      z.string().trim().min(2).max(200),
  hospitalDepartment: z.string().trim().max(160).optional().nullable(),
  preOpRequirements:  z.string().trim().max(2000).optional().nullable(),
  estimatedStayDays:  z.number().int().min(1).max(180).optional().nullable(),
  surgeryCountry:     z.string().trim().max(80).optional().nullable(),
  surgeryCity:        z.string().trim().max(100).optional().nullable(),
  notes:              z.string().trim().max(1000).optional().nullable(),
  fee:                z.number().min(0).max(1000000).optional().nullable(),
  clearedToTravel:    z.boolean().optional(),
})

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAuth()
    if (!auth.success) return fromAppError(auth.error)
    const { userId, role } = auth.context

    if (role !== Role.DOCTOR && role !== Role.FACILITY) {
      return forbidden('فقط الأطباء والمنشآت الصحية يمكنهم جدولة مواعيد العمليات الجراحية')
    }

    const body = await req.json().catch(() => null)
    const parsed = ScheduleSurgerySchema.safeParse(body)
    if (!parsed.success) return fromZodError(parsed.error)

    const input = parsed.data
    const scheduledDate = new Date(input.scheduledAt)
    if (Number.isNaN(scheduledDate.getTime()) || scheduledDate <= new Date()) {
      return badRequest('يجب أن يكون موعد العملية في المستقبل')
    }

    const patient = await prisma.user.findUnique({
      where: { id: input.clientUserId },
      select: { id: true, isActive: true },
    })
    if (!patient || !patient.isActive) {
      return fail('حساب المريض غير موجود أو غير نشط', { code: 'NOT_FOUND', status: 404 })
    }

    let resolvedDoctorId: string | null = null
    let resolvedFacilityId: string | null = null
    let resolvedCountry = cleanOptionalText(input.surgeryCountry, 80) ?? null
    let resolvedCity = cleanOptionalText(input.surgeryCity, 100) ?? null
    let notifyFacilityUserId: string | null = null
    let notifyDoctorUserId: string | null = null
    let providerLabel = 'مقدم الرعاية'

    if (role === Role.DOCTOR) {
      const doctor = await prisma.doctorProfile.findUnique({
        where: { userId },
        select: { id: true, firstName: true, lastName: true, city: true, country: true },
      })
      if (!doctor) return fail('ملف الطبيب غير مكتمل', { code: 'BAD_REQUEST', status: 400 })
      if (input.clientUserId === userId) {
        return forbidden('لا يمكنك جدولة عملية جراحية لنفسك')
      }

      const clientProfileId = await getClientProfileId(input.clientUserId)
      const hasRelationship = clientProfileId
        ? await assertDoctorPatientRelationship(doctor.id, clientProfileId)
        : false
      if (!hasRelationship) {
        return forbidden('يجب وجود استشارة أو موعد سابق مع المريض قبل جدولة عملية جراحية')
      }

      resolvedDoctorId = doctor.id
      resolvedCountry = resolvedCountry ?? doctor.country ?? null
      resolvedCity = resolvedCity ?? doctor.city ?? null
      providerLabel = `د. ${doctor.firstName} ${doctor.lastName}`

      if (input.facilityId) {
        const facility = await prisma.facilityProfile.findFirst({
          where: { id: input.facilityId, deletedAt: null, approvalStatus: 'APPROVED' },
          select: { id: true, userId: true, name: true, city: true, country: true },
        })
        if (!facility) return badRequest('المنشأة المحددة غير متاحة')
        resolvedFacilityId = facility.id
        resolvedCountry = facility.country ?? resolvedCountry
        resolvedCity = facility.city ?? resolvedCity
        notifyFacilityUserId = facility.userId
        providerLabel = facility.name
      }
    } else {
      const facility = await prisma.facilityProfile.findUnique({
        where: { userId },
        select: { id: true, name: true, city: true, country: true },
      })
      if (!facility) return fail('ملف المنشأة غير مكتمل', { code: 'BAD_REQUEST', status: 400 })
      if (input.clientUserId === userId) {
        return forbidden('لا يمكنك جدولة عملية جراحية لحساب المنشأة نفسه')
      }

      const [existingApt, existingRef] = await Promise.all([
        prisma.appointment.findFirst({
          where: {
            clientId: input.clientUserId,
            deletedAt: null,
            OR: [
              { facilityId: facility.id },
              { doctor: { facilities: { some: { facilityId: facility.id, isActive: true } } } },
            ],
          },
          select: { id: true },
        }),
        prisma.referral.findFirst({
          where: {
            clientId: input.clientUserId,
            toFacilityId: facility.id,
          },
          select: { id: true },
        }),
      ])
      if (!existingApt && !existingRef) {
        return forbidden('يجب وجود موعد أو إحالة سابقة مع المريض قبل جدولة عملية جراحية')
      }

      resolvedFacilityId = facility.id
      resolvedCountry = resolvedCountry ?? facility.country ?? null
      resolvedCity = resolvedCity ?? facility.city ?? null
      providerLabel = facility.name

      if (input.doctorId) {
        const linked = await prisma.doctorFacility.findFirst({
          where: { facilityId: facility.id, doctorId: input.doctorId, isActive: true },
          select: { doctor: { select: { id: true, userId: true } } },
        })
        if (!linked) return badRequest('الطبيب غير مرتبط بهذه المنشأة')
        resolvedDoctorId = linked.doctor.id
        notifyDoctorUserId = linked.doctor.userId
      }
    }

    const initialTravelStatus = input.clearedToTravel
      ? TravelReadinessStatus.READY_TO_TRAVEL
      : TravelReadinessStatus.PENDING_PREP

    // Atomic: advisory lock + conflict re-check + create in one transaction,
    // so a surgery cannot race a patient booking into the same slot.
    let appointment
    try {
      appointment = await createAppointmentWithConflictGuard(
        {
        clientId: input.clientUserId,
        doctorId: resolvedDoctorId,
        facilityId: resolvedFacilityId,
        type: AppointmentType.IN_PERSON,
        purpose: AppointmentPurpose.SURGERY,
        status: AppointmentStatus.CONFIRMED,
        scheduledAt: scheduledDate,
        duration: input.duration,
        reason: input.procedureName,
        notes: cleanOptionalText(input.notes, 1000) ?? null,
        fee: input.fee != null ? input.fee : null,
        procedureName: input.procedureName,
        hospitalDepartment: cleanOptionalText(input.hospitalDepartment, 160) ?? null,
        preOpRequirements: cleanOptionalText(input.preOpRequirements, 2000) ?? null,
        estimatedStayDays: input.estimatedStayDays ?? null,
        surgeryCountry: resolvedCountry,
        surgeryCity: resolvedCity,
          travelStatus: initialTravelStatus,
          travelConfirmedAt: input.clearedToTravel ? new Date() : null,
        },
        {
          doctorId: resolvedDoctorId ?? undefined,
          facilityId: resolvedFacilityId ?? undefined,
          scheduledAt: scheduledDate,
          duration: input.duration,
        },
      )
    } catch (err) {
      if (isSlotTakenError(err)) {
        return fail('يوجد تعارض في الجدول الزمني لهذا الوقت، يرجى اختيار موعد آخر', {
          code: SLOT_TAKEN_CODE,
          status: 409,
        })
      }
      throw err
    }

    createRemindersForAppointment(appointment.id).catch(console.error)

    const notifRows = [
      {
        userId: input.clientUserId,
        type: input.clearedToTravel ? 'SURGERY_CLEARED_FOR_TRAVEL' : 'SURGERY_SCHEDULED',
        title: input.clearedToTravel
          ? 'تمت جدولة العملية والموافقة على السفر'
          : 'تمت جدولة موعد عملية جراحية',
        body: `حدد ${providerLabel} موعداً لعملية: ${input.procedureName}. راجع متطلبات ما قبل السفر من صفحة مواعيدك.`,
        data: { appointmentId: appointment.id, actionPath: '/dashboard/client/appointments' },
      },
    ]
    if (notifyFacilityUserId) {
      notifRows.push({
        userId: notifyFacilityUserId,
        type: 'SURGERY_SCHEDULED',
        title: 'موعد عملية جراحية جديد',
        body: `تمت جدولة عملية: ${input.procedureName}.`,
        data: { appointmentId: appointment.id, actionPath: '/dashboard/facility/appointments' },
      })
    }
    if (notifyDoctorUserId) {
      notifRows.push({
        userId: notifyDoctorUserId,
        type: 'SURGERY_SCHEDULED',
        title: 'تم إسناد موعد عملية جراحية',
        body: `تمت جدولة عملية: ${input.procedureName} لدى ${providerLabel}.`,
        data: { appointmentId: appointment.id, actionPath: '/dashboard/doctor/schedule' },
      })
    }

    await prisma.notification.createMany({ data: notifRows })
    void dispatchWebPushForMany(prisma, notifRows)

    return created(appointment)
  } catch (err) {
    console.error('[POST /api/appointments/surgery]', err)
    return serverError()
  }
}
