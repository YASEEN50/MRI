// src/app/api/publications/[id]/route.ts
import { NextRequest } from 'next/server'
import { requireAuth } from '@/infrastructure/auth/providers/role-guard'
import { prisma } from '@/lib/prisma'
import { ok, fromAppError, serverError, fail } from '@/lib/api-response'
import { Role, PublicationStatus } from '@prisma/client'
import { notifyAdminsPublicationPendingReview } from '@/lib/notifications/service'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { getFollowState } from '@/lib/follows/service'

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params

    const pub = await prisma.publication.findFirst({
      where:   { id, deletedAt: null },
      include: {
        doctor: {
          select: {
            id: true, firstName: true, lastName: true,
            specialization: true, avatarUrl: true, bio: true,
            city: true, averageRating: true, totalReviews: true, userId: true,
          },
        },
      },
    })

    if (!pub || pub.status !== PublicationStatus.PUBLISHED) {
      return fail('المنشور غير موجود', { code: 'NOT_FOUND', status: 404 })
    }

    await prisma.publication.update({
      where: { id },
      data:  { viewCount: { increment: 1 } },
    })

    const session = await getServerSession(authOptions)
    const viewerUserId = session?.user?.id ?? null
    const [myLike, authorFollow] = await Promise.all([
      viewerUserId
        ? prisma.publicationLike.findUnique({
            where: { userId_publicationId: { userId: viewerUserId, publicationId: id } },
            select: { id: true },
          })
        : Promise.resolve(null),
      pub.doctor
        ? getFollowState({
            viewerUserId,
            targetType: 'DOCTOR',
            targetId: pub.doctor.id,
            targetOwnerUserId: pub.doctor.userId,
          })
        : Promise.resolve(null),
    ])

    return ok({
      id:          pub.id,
      title:       pub.title,
      summary:     pub.summary,
      content:     pub.content,
      type:        pub.type,
      tags:        pub.tags,
      coverUrl:    pub.coverUrl,
      viewCount:   pub.viewCount + 1,
      likeCount:   pub.likeCount,
      liked:       Boolean(myLike),
      isAuthenticated: Boolean(viewerUserId),
      authorFollow,
      publishedAt: pub.publishedAt,
      author: pub.doctor ? {
        id:             pub.doctor.id,
        name:           `د. ${pub.doctor.firstName} ${pub.doctor.lastName}`,
        specialization: pub.doctor.specialization,
        avatarUrl:      pub.doctor.avatarUrl,
        bio:            pub.doctor.bio,
        city:           pub.doctor.city,
        rating:         Number(pub.doctor.averageRating),
        reviews:        pub.doctor.totalReviews,
      } : null,
    })
  } catch (err) {
    console.error('[GET /api/publications/[id]]', err)
    return serverError()
  }
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireAuth({ roles: [Role.DOCTOR] })
    if (!auth.success) return fromAppError(auth.error)

    const { id } = await params
    const body   = await req.json()

    const doctor = await prisma.doctorProfile.findUnique({
      where: { userId: auth.context.userId }, select: { id: true },
    })

    const pub = await prisma.publication.findFirst({ where: { id, deletedAt: null } })
    if (!pub || pub.doctorId !== doctor?.id) return fail('غير مصرح', { code: 'FORBIDDEN', status: 403 })

    const updateData: Record<string, unknown> = {
      ...(body.title    && { title:   body.title }),
      ...(body.summary  !== undefined && { summary: body.summary }),
      ...(body.content  && { content: body.content }),
      ...(body.tags     && { tags:    body.tags }),
      ...(body.coverUrl && { coverUrl: body.coverUrl }),
    }

    if (body.publish !== undefined) {
      if (body.publish) {
        if (pub.status === PublicationStatus.PUBLISHED) {
          // already live
        } else if (pub.status !== PublicationStatus.PENDING_REVIEW) {
          updateData.status = PublicationStatus.PENDING_REVIEW
          updateData.publishedAt = null
        }
      } else if (pub.status === PublicationStatus.PUBLISHED) {
        updateData.status = PublicationStatus.DRAFT
        updateData.publishedAt = null
      } else if (pub.status !== PublicationStatus.PENDING_REVIEW) {
        updateData.status = PublicationStatus.DRAFT
        updateData.publishedAt = null
      }
    }

    const updated = await prisma.publication.update({
      where: { id },
      data:  updateData,
    })

    if (
      body.publish === true &&
      updated.status === PublicationStatus.PENDING_REVIEW &&
      pub.status !== PublicationStatus.PENDING_REVIEW
    ) {
      await notifyAdminsPublicationPendingReview(updated.id, updated.doctorId, updated.title)
    }

    return ok({ message: 'تم تحديث المنشور', status: updated.status })
  } catch (err) {
    console.error('[PATCH /api/publications/[id]]', err)
    return serverError()
  }
}

export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireAuth({ roles: [Role.DOCTOR, Role.ADMIN, Role.OWNER] })
    if (!auth.success) return fromAppError(auth.error)

    const { id } = await params

    await prisma.publication.update({ where: { id }, data: { deletedAt: new Date() } })
    return ok({ message: 'تم حذف المنشور' })
  } catch (err) {
    console.error('[DELETE /api/publications/[id]]', err)
    return serverError()
  }
}
