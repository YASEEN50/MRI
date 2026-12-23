import { NextRequest } from 'next/server'
import { requireAdminPermissionAny, PUBLICATION_REVIEW_PERMISSIONS } from '@/lib/admin/permissions'
import { prisma } from '@/lib/prisma'
import { ok, fromAppError, serverError, fail } from '@/lib/api-response'
import { PublicationStatus } from '@prisma/client'
import { z } from 'zod'
import {
  notifyDoctorPublicationApproved,
  notifyDoctorPublicationRejected,
} from '@/lib/notifications/service'
import { notifyFollowersOfPublication } from '@/lib/follows/service'

const ReviewSchema = z.object({
  action: z.enum(['approve', 'reject']),
  notes:  z.string().max(1000).optional(),
})

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireAdminPermissionAny([...PUBLICATION_REVIEW_PERMISSIONS])
    if (!auth.success) return fromAppError(auth.error)

    const { id } = await params
    const body   = await req.json()
    const parsed = ReviewSchema.safeParse(body)
    if (!parsed.success) return fail('بيانات غير صحيحة', { code: 'BAD_REQUEST', status: 400 })

    const pub = await prisma.publication.findFirst({
      where: { id, deletedAt: null },
      include: {
        doctor: { select: { userId: true } },
      },
    })
    if (!pub) return fail('المنشور غير موجود', { code: 'NOT_FOUND', status: 404 })
    if (pub.status !== PublicationStatus.PENDING_REVIEW) {
      return fail('المنشور ليس بانتظار المراجعة', { code: 'CONFLICT', status: 409 })
    }

    const isApprove = parsed.data.action === 'approve'

    const updated = await prisma.publication.update({
      where: { id },
      data: {
        status:      isApprove ? PublicationStatus.PUBLISHED : PublicationStatus.REJECTED,
        publishedAt: isApprove ? new Date() : null,
        updatedAt:   new Date(),
      },
    })

    if (pub.doctor?.userId) {
      if (isApprove) {
        await notifyDoctorPublicationApproved(pub.doctor.userId, id, pub.title)
        await notifyFollowersOfPublication({
          doctorId: pub.doctorId,
          publicationId: id,
          publicationTitle: pub.title,
        }).catch((err) => console.error('[followers] publication notify failed:', err))
      } else {
        await notifyDoctorPublicationRejected(
          pub.doctor.userId, id, pub.title, parsed.data.notes,
        )
      }
    }

    return ok({
      message: isApprove ? 'تمت الموافقة ونشر المنشور' : 'تم رفض المنشور',
      status:  updated.status,
    })
  } catch (err) {
    console.error('[POST /api/admin/publications/[id]/review]', err)
    return serverError()
  }
}
