import { NextRequest } from 'next/server'
import { Role, AppointmentStatus } from '@prisma/client'
import { requireAuth } from '@/infrastructure/auth/providers/role-guard'
import { ok, fromAppError, serverError } from '@/lib/api-response'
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

async function canManageAppointment(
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

  return false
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
    if (!parsed.success) return ok({ error: true, message: 'بيانات غير صحيحة' })

    const { status, cancelReason, doctorNotes } = parsed.data
    const { role, userId } = auth.context

    const appointment = await prisma.appointment.findUnique({ where: { id } })
    if (!appointment || appointment.deletedAt) {
      return ok({ error: true, message: 'الموعد غير موجود' })
    }

    const allowed = await canManageAppointment(appointment, role, userId)
    if (!allowed) return ok({ error: true, message: 'غير مصرح بتعديل هذا الموعد' })

    if (status === AppointmentStatus.CONFIRMED && canActAsPatient(role)) {
      return ok({ error: true, message: 'فقط الطبيب أو المنشأة يمكنهم تأكيد الموعد' })
    }

    if (
      status === AppointmentStatus.CANCELLED &&
      canActAsPatient(role) &&
      !isAppointmentOwner(userId, appointment.clientId)
    ) {
      return ok({ error: true, message: 'لا يمكنك إلغاء موعد لا يخصك' })
    }

    if (!canTransitionAppointmentStatus(appointment.status, status, role)) {
      return ok({ error: true, message: 'لا يمكن تغيير حالة الموعد بهذا الشكل' })
    }

    if (doctorNotes && !canSetDoctorNotes(role)) {
      return ok({ error: true, message: 'ملاحظات الطبيب للطبيب أو المنشأة فقط' })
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
      return ok({ error: true, message: 'تم تحديث حالة الموعد مسبقاً، يرجى تحديث الصفحة' })
    }

    if (status === AppointmentStatus.CANCELLED) {
      cancelRemindersForAppointment(id).catch(console.error)
      notifyAppointmentCancelled(id).catch(console.error)
      if (appointment.isPaid || appointment.isDepositPaid) {
        await refundAppointmentPayments(id, cancelReason ?? 'إلغاء الموعد')
      }
    }

    if (status === AppointmentStatus.CONFIRMED) {
      notifyAppointmentConfirmed(id).catch(console.error)
    }

    if (status === AppointmentStatus.COMPLETED) {
      notifyReviewRequested(id).catch(console.error)
    }

    return ok({ id, status })
  } catch (err) {
    console.error('[PUT /api/appointments/[id]/status]', err)
    return serverError()
  }
}
