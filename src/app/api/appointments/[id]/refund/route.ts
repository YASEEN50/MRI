import { NextRequest } from 'next/server'
import { Role } from '@prisma/client'
import { requireAuth } from '@/infrastructure/auth/providers/role-guard'
import { ok, fromAppError, serverError, fail } from '@/lib/api-response'
import { prisma } from '@/lib/prisma'
import { refundAppointmentPayments } from '@/lib/payment/appointment-refund'
import { z } from 'zod'

const RefundSchema = z.object({
  // Omit for a full refund of the remaining paid amount.
  amount: z.number().positive().optional(),
  reason: z.string().min(5).max(500),
})

// Doctor-initiated refund (owner decision 2026-12-23): the doctor may
// return the amount to the patient, in full or in part, with a clear
// reason the patient sees. Accounting lives in refundAppointmentPayments.
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params
    const auth = await requireAuth({ roles: [Role.DOCTOR] })
    if (!auth.success) return fromAppError(auth.error)

    const body = await req.json().catch(() => null)
    const parsed = RefundSchema.safeParse(body)
    if (!parsed.success) return fail('بيانات غير صحيحة: السبب مطلوب (5 أحرف على الأقل)', { code: 'BAD_REQUEST', status: 400 })

    const doctor = await prisma.doctorProfile.findUnique({
      where: { userId: auth.context.userId },
      select: { id: true },
    })
    if (!doctor) return fail('ملف الطبيب غير موجود', { code: 'NOT_FOUND', status: 404 })

    const appointment = await prisma.appointment.findUnique({
      where: { id },
      select: { id: true, doctorId: true, deletedAt: true, isPaid: true, isDepositPaid: true },
    })
    if (!appointment || appointment.deletedAt || appointment.doctorId !== doctor.id) {
      return fail('الموعد غير موجود', { code: 'NOT_FOUND', status: 404 })
    }
    if (!appointment.isPaid && !appointment.isDepositPaid) {
      return fail('هذا الموعد غير مدفوع، لا مبلغ لإعادته', { code: 'BAD_REQUEST', status: 400 })
    }

    const result = await refundAppointmentPayments(id, parsed.data.reason, {
      amount: parsed.data.amount,
      initiatedByDoctorId: doctor.id,
    })
    if (!result.refunded && result.mode !== 'preview_no_transaction') {
      return fail(result.error ?? 'تعذر تنفيذ الاسترداد', { code: 'BAD_REQUEST', status: 400 })
    }
    return ok(result)
  } catch (err) {
    console.error('[POST /api/appointments/[id]/refund]', err)
    return serverError()
  }
}
