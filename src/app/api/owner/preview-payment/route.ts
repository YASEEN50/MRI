import { NextRequest } from 'next/server'
import { createHmac, randomUUID } from 'crypto'
import { AppointmentStatus, PaymentPolicy, Prisma, Role } from '@prisma/client'
import { z } from 'zod'
import { requireAuth } from '@/infrastructure/auth/providers/role-guard'
import { prisma } from '@/lib/prisma'
import { badRequest, fail, forbidden, fromAppError, fromZodError, ok, serverError } from '@/lib/api-response'

export const runtime = 'nodejs'

const PreviewPaymentSchema = z.object({
  appointmentId: z.string().uuid(),
  paymentType: z.enum(['FULL', 'DEPOSIT']),
})

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAuth()
    if (!auth.success) return fromAppError(auth.error)

    const dbUser = await prisma.user.findFirst({
      where: { id: auth.context.userId, deletedAt: null },
      select: { id: true, role: true, isActive: true },
    })
    if (!dbUser || !dbUser.isActive || dbUser.role !== Role.OWNER) {
      return forbidden('محاكاة الدفع متاحة لمالك المنصة فقط في وضع المعاينة')
    }

    const body = await req.json().catch(() => null)
    const parsed = PreviewPaymentSchema.safeParse(body)
    if (!parsed.success) return fromZodError(parsed.error)

    const { appointmentId, paymentType } = parsed.data
    const appointment = await prisma.appointment.findFirst({
      where: { id: appointmentId, clientId: dbUser.id, deletedAt: null },
      include: {
        doctor: {
          select: {
            id: true,
            consultationFee: true,
            paymentPolicy: true,
            depositPercentage: true,
          },
        },
      },
    })
    if (!appointment) {
      return fail('الموعد غير موجود', { code: 'NOT_FOUND', status: 404 })
    }
    if (appointment.status === AppointmentStatus.CANCELLED) {
      return badRequest('لا يمكن تجربة الدفع لموعد ملغي')
    }
    if (appointment.isPaid) {
      return badRequest('تم تسجيل هذا الموعد كمدفوع بالفعل')
    }
    if (paymentType === 'DEPOSIT' && appointment.isDepositPaid) {
      return badRequest('تم تسجيل العربون كمدفوع بالفعل')
    }

    const fee = Number(appointment.fee ?? appointment.doctor?.consultationFee ?? 0)
    if (fee <= 0) {
      return badRequest('لا توجد رسوم محددة لهذا الموعد')
    }

    const policy = appointment.doctor?.paymentPolicy ?? PaymentPolicy.PAY_ON_SERVICE
    const depositPct = Number(appointment.doctor?.depositPercentage ?? 30)
    const simulatedAmount =
      paymentType === 'DEPOSIT'
        ? fee * (depositPct / 100)
        : appointment.isDepositPaid
          ? Math.max(fee - Number(appointment.depositAmount ?? fee * (depositPct / 100)), 0)
          : fee

    const now = new Date()
    const updated = await prisma.appointment.update({
      where: { id: appointmentId },
      data:
        paymentType === 'DEPOSIT'
          ? {
              isDepositPaid: true,
              depositAmount: simulatedAmount,
              paidAt: now,
            }
          : {
              isPaid: true,
              paidAt: now,
            },
      select: {
        id: true,
        isPaid: true,
        isDepositPaid: true,
        depositAmount: true,
        paidAt: true,
      },
    })

    // Record an audit entry without touching real financial Transaction totals or doctor piBalance.
    try {
      const secret = process.env.AUDIT_LOG_SECRET?.trim()
      if (secret) {
        const auditId = randomUUID()
        const action = 'OWNER_PREVIEW_PAYMENT_SIMULATED'
        const hmac = createHmac('sha256', secret)
          .update([auditId, dbUser.id, action, appointmentId, now.toISOString()].join('|'))
          .digest('hex')
        await prisma.auditLog.create({
          data: {
            id: auditId,
            actorId: dbUser.id,
            actorRole: 'OWNER_PREVIEW',
            action,
            targetType: 'Appointment',
            targetId: appointmentId,
            payload: {
              paymentType,
              policy,
              simulatedAmount,
              isDemoSimulation: true,
            } as Prisma.InputJsonValue,
            hmacSignature: hmac,
            createdAt: now,
          },
        })
      }
    } catch (auditErr) {
      console.error('[owner preview-payment audit]', auditErr)
    }

    return ok({
      ...updated,
      simulatedAmount,
      demo: true,
    })
  } catch (err) {
    console.error('[POST /api/owner/preview-payment]', err)
    return serverError()
  }
}
