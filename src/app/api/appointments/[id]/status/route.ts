import { NextRequest } from 'next/server'
import { Role, AppointmentStatus } from '@prisma/client'
import { requireAuth } from '@/infrastructure/auth/providers/role-guard'
import { ok, fromAppError, serverError, fail } from '@/lib/api-response'
import { prisma } from '@/lib/prisma'
import { cancelRemindersForAppointment } from '@/lib/cron/reminders.service'
import { canFacilityManageAppointment } from '@/lib/facility/appointment-scope'
import {
  notifyAppointmentConfirmed,
  notifyAppointmentCancelled,
} from '@/lib/appointments/notifications'
import { notifyReviewRequested } from '@/lib/reviews/notifications'
import { canActAsPatient, isAppointmentOwner } from '@/lib/client/patient-access'
import { refundAppointmentPayments } from '@/lib/payment/appointment-refund'
import { releaseAppointmentDoctorShares } from '@/lib/payment/platform-fee'
import {
  canSetDoctorNotes,
  canTransitionAppointmentStatus,
} from '@/lib/appointments/status-transitions'
import { z } from 'zod'

const UpdateStatusSchema = z.object({
  status: z.enum(['CONFIRMED', 'CANCELLED', 'COMPLETED', 'NO_SHOW']),
  cancelReason: z.string().optional(),
  doctorNotes: z.string().optional(),
})

async function resolveAppointmentActorRole(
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

export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params
    const auth = await requireAuth()
    if (!auth.success) return fromAppError(auth.error)

    const body = await req.json()
    const parsed = UpdateStatusSchema.safeParse(body)
    if (!parsed.success) return fail('بيانات غير صحيحة', { code: 'BAD_REQUEST', status: 400 })

    const { status, cancelReason, doctorNotes } = parsed.data
    const { role, userId } = auth.context

    const appointment = await prisma.appointment.findUnique({ where: { id } })
    if (!appointment || appointment.deletedAt) {
      return fail('الموعد غير موجود', { code: 'NOT_FOUND', status: 404 })
    }

    const actingRole = await resolveAppointmentActorRole(appointment, role, userId)
    if (!actingRole) return fail('غير مصرح بتعديل هذا الموعد', { code: 'FORBIDDEN', status: 403 })

    if (status === AppointmentStatus.CONFIRMED && actingRole === Role.CLIENT) {
      return fail('فقط الطبيب أو المنشأة يمكنهم تأكيد الموعد', { code: 'BAD_REQUEST', status: 400 })
    }

    if (
      status === AppointmentStatus.CANCELLED &&
      actingRole === Role.CLIENT &&
      !isAppointmentOwner(userId, appointment.clientId)
    ) {
      return fail('لا يمكنك إلغاء موعد لا يخصك', { code: 'FORBIDDEN', status: 403 })
    }

    if (!canTransitionAppointmentStatus(appointment.status, status, actingRole)) {
      return fail('لا يمكن تغيير حالة الموعد بهذا الشكل', { code: 'BAD_REQUEST', status: 400 })
    }

    if (doctorNotes && !canSetDoctorNotes(actingRole)) {
      return fail('ملاحظات الطبيب للطبيب أو المنشأة فقط', { code: 'BAD_REQUEST', status: 400 })
    }

    const claimed = await prisma.appointment.updateMany({
      where: { id, status: appointment.status, deletedAt: null },
      data: {
        status,
        ...(cancelReason && { cancelReason }),
        ...(doctorNotes && { doctorNotes }),
        ...(status === AppointmentStatus.CANCELLED && { cancelledBy: userId }),
        updatedAt: new Date(),
      },
    })
    if (claimed.count === 0) {
      return fail('تم تحديث حالة الموعد مسبقاً، يرجى تحديث الصفحة', { code: 'BAD_REQUEST', status: 400 })
    }

    let refund: Awaited<ReturnType<typeof refundAppointmentPayments>> | null = null
    if (status === AppointmentStatus.CANCELLED) {
      cancelRemindersForAppointment(id).catch(console.error)
      notifyAppointmentCancelled(id).catch(console.error)
      // Always attempt: a completed payment Transaction is the source
      // of truth, not the isPaid flags (they can desync). No payment
      // returns explicit no_payment; preview returns preview state.
      refund = await refundAppointmentPayments(id, cancelReason ?? 'إلغاء الموعد')
    }

    if (status === AppointmentStatus.CONFIRMED) {
      notifyAppointmentConfirmed(id).catch(console.error)
    }

    if (status === AppointmentStatus.COMPLETED) {
      await releaseAppointmentDoctorShares(id).catch(console.error)
      notifyReviewRequested(id).catch(console.error)
    }

    return ok({ id, status, refund })
  } catch (err) {
    console.error('[PUT /api/appointments/[id]/status]', err)
    return serverError()
  }
}
