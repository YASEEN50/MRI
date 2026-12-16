import { AppointmentStatus } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { ok, fromAppError, serverError } from '@/lib/api-response'
import { requireFacilityProfile } from '@/lib/facility/require-facility-profile'
import { buildFacilityAppointmentWhere } from '@/lib/facility/appointment-scope'

export async function GET() {
  try {
    const auth = await requireFacilityProfile()
    if (!auth.success) return fromAppError(auth.error)

    const now = new Date()
    const [
      facility,
      totalDoctors,
      activeDoctors,
      departmentsCount,
      activeShiftsNow,
      availabilityCount,
      apptWhere,
    ] = await Promise.all([
      prisma.facilityProfile.findUnique({
        where: { id: auth.facilityId },
        select: {
          id: true,
          name: true,
          type: true,
          approvalStatus: true,
          approvalNotes: true,
          licenseNumber: true,
          licenseExpiryDate: true,
          averageRating: true,
          totalReviews: true,
        },
      }),
      prisma.doctorFacility.count({ where: { facilityId: auth.facilityId } }),
      prisma.doctorFacility.count({ where: { facilityId: auth.facilityId, isActive: true } }),
      prisma.facilityDepartment.count({ where: { facilityId: auth.facilityId, isActive: true } }),
      prisma.onCallShift.count({
        where: {
          facilityId: auth.facilityId,
          isPublished: true,
          startsAt: { lte: now },
          endsAt: { gt: now },
        },
      }),
      prisma.availability.count({ where: { facilityId: auth.facilityId, isActive: true } }),
      buildFacilityAppointmentWhere(auth.facilityId),
    ])

    const [totalAppointments, pendingAppointments, confirmedAppointments, completedAppointments] =
      await Promise.all([
        prisma.appointment.count({ where: apptWhere }),
        prisma.appointment.count({ where: { ...apptWhere, status: AppointmentStatus.PENDING } }),
        prisma.appointment.count({ where: { ...apptWhere, status: AppointmentStatus.CONFIRMED } }),
        prisma.appointment.count({ where: { ...apptWhere, status: AppointmentStatus.COMPLETED } }),
      ])

    return ok({
      facilityId: auth.facilityId,
      name: facility?.name ?? '',
      type: facility?.type ?? '',
      approvalStatus: facility?.approvalStatus ?? 'PENDING',
      approvalNotes: facility?.approvalNotes ?? null,
      licenseNumber: facility?.licenseNumber ?? '',
      licenseExpiryDate: facility?.licenseExpiryDate?.toISOString() ?? null,
      totalDoctors,
      activeDoctors,
      departmentsCount,
      activeShiftsNow,
      hasAvailability: availabilityCount > 0,
      availabilityDaysCount: availabilityCount,
      totalAppointments,
      pendingAppointments,
      confirmedAppointments,
      completedAppointments,
      averageRating: Number(facility?.averageRating ?? 0),
      totalReviews: facility?.totalReviews ?? 0,
    })
  } catch (err) {
    console.error('[GET /api/facility/overview]', err)
    return serverError()
  }
}
