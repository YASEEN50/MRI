import { prisma } from '@/lib/prisma'
import { AppointmentStatus } from '@prisma/client'
import { notifyReviewReceived } from '@/lib/reviews/notifications'
import { refreshFacilityRatingStats } from '@/lib/reviews/update-facility-rating'
import type { CreateReviewResult } from '@/lib/reviews/create-review'

export interface CreateFacilityReviewInput {
  clientUserId: string
  facilityId: string
  appointmentId: string
  rating: number
  comment?: string
}

export async function createFacilityReview(
  input: CreateFacilityReviewInput,
): Promise<CreateReviewResult> {
  const facility = await prisma.facilityProfile.findFirst({
    where: { id: input.facilityId, deletedAt: null },
    select: { id: true },
  })
  if (!facility) {
    return { ok: false, message: 'المنشأة غير موجودة', status: 404 }
  }

  const appointment = await prisma.appointment.findFirst({
    where: {
      id: input.appointmentId,
      clientId: input.clientUserId,
      facilityId: input.facilityId,
      status: AppointmentStatus.COMPLETED,
      deletedAt: null,
    },
  })
  if (!appointment) {
    return {
      ok: false,
      message: 'يمكن التقييم فقط بعد إتمام موعد مكتمل مع هذه المنشأة',
      status: 403,
    }
  }

  const existing = await prisma.review.findFirst({
    where: { appointmentId: input.appointmentId },
  })
  if (existing) {
    return { ok: false, message: 'لقد قمت بتقييم هذا الموعد مسبقاً', status: 409 }
  }

  const review = await prisma.review.create({
    data: {
      clientId: input.clientUserId,
      facilityId: input.facilityId,
      doctorId: appointment.doctorId ?? undefined,
      appointmentId: input.appointmentId,
      rating: input.rating,
      comment: input.comment,
    },
  })

  await refreshFacilityRatingStats(input.facilityId)
  notifyReviewReceived(review.id).catch(console.error)

  return { ok: true, reviewId: review.id, rating: review.rating }
}
