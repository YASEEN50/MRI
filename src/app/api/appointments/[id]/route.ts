import { NextRequest } from 'next/server'
import { Role } from '@prisma/client'
import { requireAuth } from '@/infrastructure/auth/providers/role-guard'
import { ok, fromAppError, serverError, fail } from '@/lib/api-response'
import { prisma } from '@/lib/prisma'
import { canActAsPatient, isAppointmentOwner } from '@/lib/client/patient-access'
import { appointmentVideoFields } from '@/lib/appointments/online-video'
import { canFacilityManageAppointment } from '@/lib/facility/appointment-scope'

async function canViewAppointment(
  appointment: { clientId: string; doctorId: string | null; facilityId: string | null },
  role: Role,
  userId: string,
): Promise<boolean> {
  if (canActAsPatient(role) && isAppointmentOwner(userId, appointment.clientId)) return true

  if (role === Role.DOCTOR && appointment.doctorId) {
    const doctor = await prisma.doctorProfile.findUnique({
      where: { userId },
      select: { id: true },
    })
    return doctor?.id === appointment.doctorId
  }

  if (role === Role.FACILITY) {
    const facility = await prisma.facilityProfile.findUnique({
      where: { userId },
      select: { id: true },
    })
    if (!facility) return false
    return canFacilityManageAppointment(facility.id, appointment)
  }

  return role === Role.ADMIN || role === Role.OWNER
}

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const auth = await requireAuth()
    if (!auth.success) return fromAppError(auth.error)

    const { id } = await params
    const appointment = await prisma.appointment.findFirst({
      where: { id, deletedAt: null },
      include: {
        doctor: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            specialization: true,
            avatarUrl: true,
            city: true,
            country: true,
          },
        },
        facility: { select: { id: true, name: true, city: true, country: true } },
        review: { select: { id: true, rating: true } },
      },
    })

    if (!appointment) return fail('الموعد غير موجود', { code: 'NOT_FOUND', status: 404 })

    const allowed = await canViewAppointment(
      appointment,
      auth.context.role,
      auth.context.userId,
    )
    if (!allowed) return fail('غير مصرح', { code: 'FORBIDDEN', status: 403 })

    return ok({
      id:           appointment.id,
      status:       appointment.status,
      type:               appointment.type,
      purpose:            appointment.purpose,
      procedureName:      appointment.procedureName,
      surgeryCountry:     appointment.surgeryCountry ?? appointment.facility?.country ?? appointment.doctor?.country ?? null,
      surgeryCity:        appointment.surgeryCity ?? appointment.facility?.city ?? appointment.doctor?.city ?? null,
      hospitalDepartment: appointment.hospitalDepartment,
      preOpRequirements:  appointment.preOpRequirements,
      estimatedStayDays:  appointment.estimatedStayDays,
      travelStatus:       appointment.travelStatus,
      travelArrivalDate:  appointment.travelArrivalDate,
      travelConfirmedAt:  appointment.travelConfirmedAt,
      travelNotes:        appointment.travelNotes,
      scheduledAt:        appointment.scheduledAt,
      duration:     appointment.duration,
      reason:       appointment.reason,
      doctorId:     appointment.doctorId,
      facilityId:   appointment.facilityId,
      doctor: appointment.doctor
        ? `د. ${appointment.doctor.firstName} ${appointment.doctor.lastName}`
        : null,
      doctorDetails: appointment.doctor,
      facility:     appointment.facility?.name ?? null,
      hasReview:    !!appointment.review,
      reviewRating: appointment.review?.rating ?? null,
      canReview:
        canActAsPatient(auth.context.role) &&
        isAppointmentOwner(auth.context.userId, appointment.clientId) &&
        appointment.status === 'COMPLETED' &&
        !!(appointment.doctorId || appointment.facilityId) &&
        !appointment.review,
      ...appointmentVideoFields({
        id: appointment.id,
        type: appointment.type,
        status: appointment.status,
        scheduledAt: appointment.scheduledAt,
        duration: appointment.duration,
      }),
    })
  } catch (err) {
    console.error('[GET /api/appointments/[id]]', err)
    return serverError()
  }
}
