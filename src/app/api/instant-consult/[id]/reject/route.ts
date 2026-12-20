import { NextRequest } from 'next/server'
import { InstantConsultStatus, Role } from '@prisma/client'
import { requireAuth } from '@/infrastructure/auth/providers/role-guard'
import { ok, fromAppError, serverError, fail } from '@/lib/api-response'
import { prisma } from '@/lib/prisma'
import { refundInstantConsultPayment } from '@/lib/payment/instant-consult-escrow'
import { buildInstantConsultRefundMessage } from '@/lib/payment/instant-consult-refund-split'

export async function POST(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const auth = await requireAuth({ roles: [Role.DOCTOR] })
    if (!auth.success) return fromAppError(auth.error)

    const { id } = await params
    const doctor = await prisma.doctorProfile.findUnique({
      where: { userId: auth.context.userId },
      select: { id: true, specialization: true },
    })
    if (!doctor) return fail('ملف الطبيب غير موجود', { code: 'NOT_FOUND', status: 404 })

    const broadcastDismiss = await prisma.instantConsultRequest.findFirst({
      where: {
        id,
        status: InstantConsultStatus.PENDING,
        isBroadcast: true,
        doctorId: null,
        targetSpecialization: {
          contains: doctor.specialization,
          mode: 'insensitive',
        },
      },
    })
    if (broadcastDismiss) {
      return ok({
        rejected: true,
        dismissed: true,
        message: 'تم تجاهل طلب البث — الطلب ما زال متاحاً لأطباء آخرين',
      })
    }

    const request = await prisma.instantConsultRequest.findFirst({
      where: { id, doctorId: doctor.id, status: InstantConsultStatus.PENDING },
    })
    if (!request) return fail('الطلب غير موجود', { code: 'NOT_FOUND', status: 404 })

    await prisma.instantConsultRequest.update({
      where: { id },
      data: { status: InstantConsultStatus.REJECTED, rejectedAt: new Date() },
    })

    const refund = await refundInstantConsultPayment(id)

    const client = await prisma.clientProfile.findUnique({
      where: { id: request.clientId },
      select: { userId: true },
    })
    if (client) {
      await prisma.notification.create({
        data: {
          userId: client.userId,
          title: '❌ لم يقبل الطبيب',
          body: refund.refunded
            ? `لم يقبل الطبيب الاستشارة — ${buildInstantConsultRefundMessage(
                { creditRefund: refund.creditRefund ?? 0, walletRefund: refund.walletRefund ?? 0 },
                refund.walletMode ?? 'skipped',
              )}`
            : 'لم يقبل الطبيب الاستشارة الفورية — جرّب طبيباً آخر',
          type: 'INSTANT_CONSULT_REJECTED',
          data: { requestId: id },
        },
      })
    }

    return ok({ rejected: true })
  } catch (err) {
    console.error('[POST /api/instant-consult/[id]/reject]', err)
    return serverError()
  }
}
