import { NextRequest } from 'next/server'
import { InstantConsultStatus, Role } from '@prisma/client'
import { requireAuth } from '@/infrastructure/auth/providers/role-guard'
import { ok, fromAppError, serverError, fail } from '@/lib/api-response'
import { prisma } from '@/lib/prisma'
import { canActAsPatient, getClientProfileId } from '@/lib/client/patient-access'
import { notifyInstantConsultReviewRequested } from '@/lib/reviews/notifications'
import { refundInstantConsultPayment } from '@/lib/payment/instant-consult-escrow'
import { buildInstantConsultRefundMessage } from '@/lib/payment/instant-consult-refund-split'

export async function POST(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const auth = await requireAuth()
    if (!auth.success) return fromAppError(auth.error)

    const { id } = await params

    if (auth.context.role === Role.DOCTOR) {
      const doctor = await prisma.doctorProfile.findUnique({
        where: { userId: auth.context.userId },
        select: { id: true },
      })
      const activeDoctorReq = doctor
        ? await prisma.instantConsultRequest.findFirst({
            where: { id, doctorId: doctor.id, status: InstantConsultStatus.ACCEPTED },
          })
        : null
      if (activeDoctorReq) {
        const request = activeDoctorReq
        await prisma.instantConsultRequest.update({
        where: { id },
        data: { status: InstantConsultStatus.COMPLETED, completedAt: new Date() },
      })
      if (request.chatRoomId) {
        await prisma.chatRoom.update({
          where: { id: request.chatRoomId },
          data: { status: 'CLOSED' },
        })
      }
        notifyInstantConsultReviewRequested(id).catch(console.error)
        return ok({ completed: true })
      }
    }

    if (canActAsPatient(auth.context.role)) {
      const profileId = await getClientProfileId(auth.context.userId)
      if (!profileId) return fail('غير مصرح', { code: 'FORBIDDEN', status: 403 })

      const request = await prisma.instantConsultRequest.findFirst({
        where: {
          id,
          clientId: profileId,
          status: { in: [InstantConsultStatus.AWAITING_PAYMENT, InstantConsultStatus.PENDING] },
        },
      })
      if (!request) return fail('لا يمكن إلغاء هذا الطلب', { code: 'BAD_REQUEST', status: 400 })

      await prisma.instantConsultRequest.update({
        where: { id },
        data: { status: InstantConsultStatus.CANCELLED },
      })

      if (request.isPaid) {
        const refund = await refundInstantConsultPayment(id)
        if (refund.refunded) {
          await prisma.notification.create({
            data: {
              userId: auth.context.userId,
              title: '💰 تم إلغاء الاستشارة واسترداد المبلغ',
              body: buildInstantConsultRefundMessage(
                {
                  creditRefund: refund.creditRefund ?? 0,
                  walletRefund: refund.walletRefund ?? 0,
                },
                refund.walletMode ?? 'skipped',
              ),
              type: 'INSTANT_CONSULT_REFUNDED',
              data: { requestId: id },
            },
          }).catch(() => {})
        }
      }

      return ok({ cancelled: true })
    }

    return fail('غير مصرح', { code: 'FORBIDDEN', status: 403 })
  } catch (err) {
    console.error('[POST /api/instant-consult/[id]/complete]', err)
    return serverError()
  }
}
