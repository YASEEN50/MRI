import { NextRequest } from 'next/server'
import { Role, TravelReadinessStatus } from '@prisma/client'
import { z } from 'zod'
import { requireAuth } from '@/infrastructure/auth/providers/role-guard'
import { prisma } from '@/lib/prisma'
import {
  badRequest,
  fail,
  forbidden,
  fromAppError,
  fromZodError,
  ok,
  serverError,
} from '@/lib/api-response'
import { canActAsPatient, isAppointmentOwner } from '@/lib/client/patient-access'
import { canFacilityManageAppointment } from '@/lib/facility/appointment-scope'
import {
  canTransitionTravelStatus,
  cleanOptionalText,
  isAppointmentOpenForTravelUpdate,
} from '@/lib/appointments/surgery'
import { dispatchWebPushForMany } from '@/lib/notifications/web-push'

export const runtime = 'nodejs'

const UpdateTravelSchema = z.object({
  travelStatus:       z.nativeEnum(TravelReadinessStatus).optional(),
  travelArrivalDate:  z.string().datetime().optional().nullable(),
  travelNotes:        z.string().max(1500).optional().nullable(),
  procedureName:      z.string().max(200).optional().nullable(),
  hospitalDepartment: z.string().max(160).optional().nullable(),
  preOpRequirements:  z.string().max(2000).optional().nullable(),
  estimatedStayDays:  z.number().int().min(1).max(180).optional().nullable(),
  surgeryCountry:     z.string().max(80).optional().nullable(),
  surgeryCity:        z.string().max(100).optional().nullable(),
})

async function resolveActorRole(
  appointment: { clientId: string; doctorId: string | null; facilityId: string | null },
  role: Role,
  userId: string,
): Promise<Role | null> {
  if (role === Role.DOCTOR && appointment.doctorId) {
    const doctor = await prisma.doctorProfile.findUnique({
      where: { userId },
      select: { id: true },
    })
    if (doctor?.id === appointment.doctorId) return Role.DOCTOR
  }
  if (role === Role.FACILITY) {
    const facility = await prisma.facilityProfile.findUnique({
      where: { userId },
      select: { id: true },
    })
    if (facility && (await canFacilityManageAppointment(facility.id, appointment))) {
      return Role.FACILITY
    }
  }
  if (canActAsPatient(role) && isAppointmentOwner(userId, appointment.clientId)) {
    return Role.CLIENT
  }
  return null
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
    const parsed = UpdateTravelSchema.safeParse(body)
    if (!parsed.success) return fromZodError(parsed.error)

    const appointment = await prisma.appointment.findFirst({
      where: { id, deletedAt: null },
      include: {
        doctor: { select: { userId: true } },
        facility: { select: { userId: true } },
      },
    })
    if (!appointment) {
      return fail('الموعد غير موجود', { code: 'NOT_FOUND', status: 404 })
    }

    const actingRole = await resolveActorRole(appointment, auth.context.role, auth.context.userId)
    if (!actingRole) {
      return forbidden('غير مصرح بتحديث خطة السفر لهذا الموعد')
    }

    if (!isAppointmentOpenForTravelUpdate(appointment.purpose, appointment.status)) {
      return badRequest('تحديث حالة السفر متاح فقط لمواعيد العمليات الجراحية النشطة')
    }

    const input = parsed.data
    const isProvider = actingRole === Role.DOCTOR || actingRole === Role.FACILITY
    const touchedProviderFields =
      input.procedureName !== undefined ||
      input.hospitalDepartment !== undefined ||
      input.preOpRequirements !== undefined ||
      input.estimatedStayDays !== undefined ||
      input.surgeryCountry !== undefined ||
      input.surgeryCity !== undefined

    if (touchedProviderFields && !isProvider) {
      return forbidden('تفاصيل العملية ومتطلبات ما قبل السفر يحدّثها الطبيب أو المستشفى فقط')
    }

    const nextStatus = input.travelStatus ?? appointment.travelStatus
    if (
      !canTransitionTravelStatus({
        purpose: appointment.purpose,
        appointmentStatus: appointment.status,
        current: appointment.travelStatus,
        next: nextStatus,
        role: actingRole,
      })
    ) {
      return badRequest(
        actingRole === Role.CLIENT
          ? 'يمكنك تأكيد خطة السفر فقط بعد موافقة الطبيب أو المستشفى على جاهزيتك للسفر'
          : 'انتقال حالة السفر غير صالح',
      )
    }

    let parsedArrival: Date | null | undefined = undefined
    if (input.travelArrivalDate !== undefined) {
      if (input.travelArrivalDate === null) {
        parsedArrival = null
      } else {
        const d = new Date(input.travelArrivalDate)
        if (Number.isNaN(d.getTime())) return badRequest('تاريخ الوصول غير صالح')
        parsedArrival = d
      }
    }

    const becameConfirmed =
      nextStatus !== appointment.travelStatus &&
      (nextStatus === TravelReadinessStatus.READY_TO_TRAVEL ||
        nextStatus === TravelReadinessStatus.CONFIRMED_TRAVEL)

    const updated = await prisma.appointment.update({
      where: { id },
      data: {
        ...(input.travelStatus !== undefined ? { travelStatus: nextStatus } : {}),
        ...(parsedArrival !== undefined ? { travelArrivalDate: parsedArrival } : {}),
        ...(input.travelNotes !== undefined ? { travelNotes: cleanOptionalText(input.travelNotes, 1500) } : {}),
        ...(isProvider && input.procedureName !== undefined
          ? { procedureName: cleanOptionalText(input.procedureName, 200) }
          : {}),
        ...(isProvider && input.hospitalDepartment !== undefined
          ? { hospitalDepartment: cleanOptionalText(input.hospitalDepartment, 160) }
          : {}),
        ...(isProvider && input.preOpRequirements !== undefined
          ? { preOpRequirements: cleanOptionalText(input.preOpRequirements, 2000) }
          : {}),
        ...(isProvider && input.estimatedStayDays !== undefined
          ? { estimatedStayDays: input.estimatedStayDays }
          : {}),
        ...(isProvider && input.surgeryCountry !== undefined
          ? { surgeryCountry: cleanOptionalText(input.surgeryCountry, 80) }
          : {}),
        ...(isProvider && input.surgeryCity !== undefined
          ? { surgeryCity: cleanOptionalText(input.surgeryCity, 100) }
          : {}),
        ...(becameConfirmed ? { travelConfirmedAt: new Date() } : {}),
      },
      select: {
        id: true,
        purpose: true,
        procedureName: true,
        surgeryCountry: true,
        surgeryCity: true,
        hospitalDepartment: true,
        preOpRequirements: true,
        estimatedStayDays: true,
        travelStatus: true,
        travelArrivalDate: true,
        travelConfirmedAt: true,
        travelNotes: true,
      },
    })

    const notifRows: Array<{
      userId: string
      type: string
      title: string
      body: string
      data: { appointmentId: string; actionPath: string }
    }> = []

    const clearedForTravel =
      isProvider &&
      nextStatus !== appointment.travelStatus &&
      nextStatus === TravelReadinessStatus.READY_TO_TRAVEL

    if (isProvider) {
      notifRows.push({
        userId: appointment.clientId,
        type: clearedForTravel ? 'SURGERY_CLEARED_FOR_TRAVEL' : 'SURGERY_TRAVEL_UPDATED',
        title: clearedForTravel
          ? 'تمت الموافقة على جاهزيتك للسفر'
          : 'تحديث خطة العملية والسفر',
        body: clearedForTravel
          ? 'أكّد مقدم الرعاية جاهزيتك للعملية — يمكنك الآن تأكيد موعد وصولك من صفحة مواعيدك.'
          : 'تم تحديث تفاصيل أو متطلبات موعد العملية الجراحية.',
        data: { appointmentId: id, actionPath: '/dashboard/client/appointments' },
      })
    } else {
      const recipients = [
        appointment.doctor?.userId
          ? { userId: appointment.doctor.userId, path: '/dashboard/doctor/schedule' }
          : null,
        appointment.facility?.userId
          ? { userId: appointment.facility.userId, path: '/dashboard/facility/appointments' }
          : null,
      ].filter((r): r is { userId: string; path: string } => !!r && r.userId !== auth.context.userId)

      for (const recipient of recipients) {
        notifRows.push({
          userId: recipient.userId,
          type: 'SURGERY_TRAVEL_UPDATED',
          title: 'تحديث خطة سفر المريض للعملية',
          body:
            nextStatus === TravelReadinessStatus.CONFIRMED_TRAVEL
              ? 'أكّد المريض خطة السفر وموعد الوصول لإجراء العملية.'
              : 'حدّث المريض بيانات السفر أو تاريخ الوصول المتوقع.',
          data: { appointmentId: id, actionPath: recipient.path },
        })
      }
    }

    if (notifRows.length > 0) {
      await prisma.notification.createMany({ data: notifRows })
      void dispatchWebPushForMany(prisma, notifRows)
    }

    return ok(updated)
  } catch (err) {
    console.error('[PATCH /api/appointments/[id]/travel]', err)
    return serverError()
  }
}
