import { NextRequest } from 'next/server'
import { InstantConsultStatus, Role } from '@prisma/client'
import { requireAuth } from '@/infrastructure/auth/providers/role-guard'
import { ok, fromAppError, serverError, notFound, badRequest, conflict } from '@/lib/api-response'
import { prisma } from '@/lib/prisma'
import {
  createChatRoomForInstantConsult,
  doctorHasActiveInstantSession,
  notifyClientInstantAccepted,
} from '@/lib/instant-consult/service'
import { refundInstantConsultPayment, settleInstantConsultOnAccept } from '@/lib/payment/instant-consult-escrow'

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
      select: {
        id: true,
        firstName: true,
        lastName: true,
        specialization: true,
        instantConsultDurationMinutes: true,
        isOnlineForInstant: true,
      },
    })
    if (!doctor) return notFound('ملف الطبيب غير موجود')
    if (!doctor.isOnlineForInstant) return badRequest('فعّل «متاح الآن» أولاً')

    const request = await prisma.instantConsultRequest.findFirst({
      where: {
        id,
        status: InstantConsultStatus.PENDING,
        OR: [
          { doctorId: doctor.id },
          {
            isBroadcast: true,
            doctorId: null,
            targetSpecialization: {
              contains: doctor.specialization,
              mode: 'insensitive',
            },
          },
        ],
      },
      include: { client: { select: { id: true, userId: true } } },
    })
    if (!request) return notFound('الطلب غير موجود أو انتهت مهلة القبول')
    if (request.client.userId === auth.context.userId) {
      return badRequest('لا يمكنك قبول استشارة طلبتها بنفسك')
    }

    if (request.expiresAt && request.expiresAt <= new Date()) {
      const expired = await prisma.instantConsultRequest.updateMany({
        where: { id, status: InstantConsultStatus.PENDING },
        data: { status: InstantConsultStatus.EXPIRED },
      })
      if (expired.count > 0) {
        await refundInstantConsultPayment(id)
      }
      return badRequest('انتهت مهلة قبول الطلب — تم استرداد المبلغ للمريض')
    }

    if (await doctorHasActiveInstantSession(doctor.id, id)) {
      return conflict('لديك استشارة نشطة أخرى')
    }

    const now = new Date()
    const sessionEndsAt = new Date(now.getTime() + doctor.instantConsultDurationMinutes * 60 * 1000)

    const claimed = await prisma.instantConsultRequest.updateMany({
      where: {
        id,
        status: InstantConsultStatus.PENDING,
        OR: [
          { doctorId: doctor.id },
          { isBroadcast: true, doctorId: null },
        ],
      },
      data: {
        status: InstantConsultStatus.ACCEPTED,
        doctorId: doctor.id,
        acceptedAt: now,
        sessionEndsAt,
      },
    })

    if (claimed.count === 0) {
      return conflict('قبل طبيب آخر هذا الطلب')
    }

    const chatRoomId = await createChatRoomForInstantConsult(request.clientId, doctor.id)
    await prisma.instantConsultRequest.update({
      where: { id },
      data: { chatRoomId },
    })

    await notifyClientInstantAccepted(
      request.client.userId,
      id,
      `د. ${doctor.firstName} ${doctor.lastName}`,
      chatRoomId,
    )

    await settleInstantConsultOnAccept(id)

    return ok({ id, chatRoomId, sessionEndsAt: sessionEndsAt.toISOString() })
  } catch (err) {
    console.error('[POST /api/instant-consult/[id]/accept]', err)
    return serverError()
  }
}
