import { InstantConsultStatus } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { getChatPath } from '@/lib/chat/paths'
import { doctorProfileApprovedWhere } from '@/lib/premio/active-premio'
import { INSTANT_CONSULT_ACCEPT_TIMEOUT_SEC } from '@/lib/instant-consult/constants'
import { refundInstantConsultPayment } from '@/lib/payment/instant-consult-escrow'

export async function expireStaleInstantConsults(): Promise<void> {
  const now = new Date()
  const expired = await prisma.instantConsultRequest.findMany({
    where: {
      status: InstantConsultStatus.PENDING,
      expiresAt: { lte: now },
    },
    select: { id: true },
  })

  for (const row of expired) {
    const updated = await prisma.instantConsultRequest.updateMany({
      where: { id: row.id, status: InstantConsultStatus.PENDING },
      data: { status: InstantConsultStatus.EXPIRED },
    })
    if (updated.count === 0) continue
    await refundInstantConsultPayment(row.id)
  }
}

export async function finalizeExpiredInstantSessions(): Promise<number> {
  const now = new Date()
  const sessions = await prisma.instantConsultRequest.findMany({
    where: {
      status: InstantConsultStatus.ACCEPTED,
      sessionEndsAt: { lte: now },
    },
    select: { id: true, chatRoomId: true },
  })

  for (const row of sessions) {
    await prisma.instantConsultRequest.update({
      where: { id: row.id },
      data: { status: InstantConsultStatus.COMPLETED, completedAt: now },
    })
    if (row.chatRoomId) {
      await prisma.chatRoom.update({
        where: { id: row.chatRoomId },
        data: { status: 'CLOSED' },
      }).catch(() => null)
    }
  }

  return sessions.length
}

export async function doctorHasActiveInstantSession(
  doctorId: string,
  excludeRequestId?: string,
): Promise<boolean> {
  const now = new Date()
  const active = await prisma.instantConsultRequest.findFirst({
    where: {
      doctorId,
      ...(excludeRequestId ? { id: { not: excludeRequestId } } : {}),
      OR: [
        { status: InstantConsultStatus.PENDING, expiresAt: { gt: now } },
        { status: InstantConsultStatus.ACCEPTED, sessionEndsAt: { gt: now } },
      ],
    },
    select: { id: true },
  })
  return !!active
}

export async function listAvailableInstantDoctors(
  specialization?: string | null,
  excludeUserId?: string,
) {
  await expireStaleInstantConsults()

  const doctors = await prisma.doctorProfile.findMany({
    where: doctorProfileApprovedWhere({
      acceptsInstantConsult: true,
      isOnlineForInstant: true,
      instantConsultFee: { not: null, gt: 0 },
      ...(excludeUserId ? { userId: { not: excludeUserId } } : {}),
      ...(specialization ? { specialization: { contains: specialization, mode: 'insensitive' } } : {}),
    }),
    select: {
      id: true,
      firstName: true,
      lastName: true,
      specialization: true,
      avatarUrl: true,
      averageRating: true,
      totalReviews: true,
      instantConsultFee: true,
      instantConsultDurationMinutes: true,
    },
    orderBy: [{ averageRating: 'desc' }, { totalReviews: 'desc' }],
    take: 50,
  })

  const available = []
  for (const d of doctors) {
    if (!(await doctorHasActiveInstantSession(d.id))) {
      available.push({
        id: d.id,
        fullName: `د. ${d.firstName} ${d.lastName}`,
        specialization: d.specialization,
        avatarUrl: d.avatarUrl,
        averageRating: Number(d.averageRating),
        totalReviews: d.totalReviews,
        fee: Number(d.instantConsultFee),
        durationMinutes: d.instantConsultDurationMinutes,
      })
    }
  }
  return available
}

export function acceptDeadlineFromNow(): Date {
  return new Date(Date.now() + INSTANT_CONSULT_ACCEPT_TIMEOUT_SEC * 1000)
}

export async function createChatRoomForInstantConsult(
  clientProfileId: string,
  doctorId: string,
): Promise<string> {
  const existing = await prisma.chatRoom.findFirst({
    where: { clientId: clientProfileId, doctorId, status: 'ACTIVE' },
    select: { id: true },
  })
  if (existing) return existing.id

  const room = await prisma.chatRoom.create({
    data: { clientId: clientProfileId, doctorId, status: 'ACTIVE' },
  })
  return room.id
}

export async function notifyDoctorsBroadcast(
  specialization: string,
  requestId: string,
  clientName: string,
) {
  const doctors = await prisma.doctorProfile.findMany({
    where: doctorProfileApprovedWhere({
      acceptsInstantConsult: true,
      isOnlineForInstant: true,
      instantConsultFee: { not: null, gt: 0 },
      specialization: { contains: specialization, mode: 'insensitive' },
    }),
    select: { id: true, userId: true },
  })

  for (const d of doctors) {
    if (await doctorHasActiveInstantSession(d.id)) continue
    await prisma.notification.create({
      data: {
        userId: d.userId,
        title: '⚡ طلب استشارة فورية (بث)',
        body: `${clientName} يطلب استشارة في ${specialization} — أول من يقبل يفوز (${INSTANT_CONSULT_ACCEPT_TIMEOUT_SEC}ث)`,
        type: 'INSTANT_CONSULT_REQUEST',
        data: { requestId, broadcast: true, actionPath: '/dashboard/doctor/instant-consult' },
      },
    })
  }
}

export async function notifyDoctorInstantRequest(doctorUserId: string, requestId: string, clientName: string) {
  await prisma.notification.create({
    data: {
      userId: doctorUserId,
      title: '⚡ طلب استشارة فورية',
      body: `${clientName} يطلب استشارة فورية — لديك ${INSTANT_CONSULT_ACCEPT_TIMEOUT_SEC} ثانية للقبول`,
      type: 'INSTANT_CONSULT_REQUEST',
      data: { requestId, actionPath: '/dashboard/doctor/instant-consult' },
    },
  })
}

export async function notifyClientInstantAccepted(
  clientUserId: string,
  requestId: string,
  doctorName: string,
  chatRoomId?: string,
) {
  await prisma.notification.create({
    data: {
      userId: clientUserId,
      title: '✅ تم قبول الاستشارة',
      body: `${doctorName} قبل طلبك — افتح المحادثة الآن`,
      type: 'INSTANT_CONSULT_ACCEPTED',
      data: {
        requestId,
        ...(chatRoomId ? { chatRoomId, actionPath: getChatPath('CLIENT', chatRoomId) } : {}),
      },
    },
  })
}
