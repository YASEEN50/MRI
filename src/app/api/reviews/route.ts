// src/app/api/reviews/route.ts
// POST — تقييم طبيب (يتطلب موعداً مكتملاً)

import { NextRequest, NextResponse } from 'next/server'
import { Role } from '@prisma/client'
import { requirePatientAuth } from '@/infrastructure/auth/providers/role-guard'
import { created, fromAppError, serverError, fail } from '@/lib/api-response'
import { createDoctorReview } from '@/lib/reviews/create-review'
import { createFacilityReview } from '@/lib/reviews/create-facility-review'
import { createInstantConsultReview } from '@/lib/reviews/create-instant-consult-review'
import { rateLimitReviews, rateLimitResponse } from '@/lib/upstash-rate-limit'
import { z } from 'zod'

const AppointmentReviewSchema = z.object({
  doctorId:      z.string().uuid().optional(),
  facilityId:    z.string().uuid().optional(),
  appointmentId: z.string().uuid(),
  rating:        z.number().int().min(1).max(5),
  comment:       z.string().max(1000).optional(),
}).refine((v) => Boolean(v.doctorId || v.facilityId), {
  message: 'يجب تحديد الطبيب أو المنشأة',
})

const InstantConsultReviewSchema = z.object({
  doctorId:         z.string().uuid(),
  instantConsultId: z.string().uuid(),
  rating:           z.number().int().min(1).max(5),
  comment:          z.string().max(1000).optional(),
})

const PostSchema = z.union([AppointmentReviewSchema, InstantConsultReviewSchema])

export async function POST(req: NextRequest) {
  try {
    const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown'
    const rl = await rateLimitReviews(ip)
    if (!rl.success) {
      return NextResponse.json(rateLimitResponse(rl), {
        status: 429,
        headers: { 'Retry-After': String(rl.resetIn) },
      })
    }

    const auth = await requirePatientAuth()
    if (!auth.success) return fromAppError(auth.error)

    const body   = await req.json()
    const parsed = PostSchema.safeParse(body)
    if (!parsed.success) return fail('بيانات غير صحيحة', { code: 'BAD_REQUEST', status: 400 })

    const result = 'appointmentId' in parsed.data
      ? parsed.data.doctorId
        ? await createDoctorReview({
            clientUserId:  auth.context.userId,
            doctorId:      parsed.data.doctorId,
            appointmentId: parsed.data.appointmentId,
            rating:        parsed.data.rating,
            comment:       parsed.data.comment,
          })
        : await createFacilityReview({
            clientUserId:  auth.context.userId,
            facilityId:    parsed.data.facilityId!,
            appointmentId: parsed.data.appointmentId,
            rating:        parsed.data.rating,
            comment:       parsed.data.comment,
          })
      : await createInstantConsultReview({
          clientUserId:     auth.context.userId,
          doctorId:         parsed.data.doctorId,
          instantConsultId: parsed.data.instantConsultId,
          rating:           parsed.data.rating,
          comment:          parsed.data.comment,
        })

    if (!result.ok) {
      return NextResponse.json(
        { success: false, error: { message: result.message } },
        { status: result.status },
      )
    }

    return created({ id: result.reviewId, rating: result.rating })
  } catch (err) {
    console.error('[POST /api/reviews]', err)
    return serverError()
  }
}
