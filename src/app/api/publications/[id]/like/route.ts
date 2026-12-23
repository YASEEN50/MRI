import { NextRequest } from 'next/server'
import { Prisma, PublicationStatus } from '@prisma/client'
import { requireAuth } from '@/infrastructure/auth/providers/role-guard'
import { ok, fromAppError, serverError, fail } from '@/lib/api-response'
import { prisma } from '@/lib/prisma'
import { nextLikeCount } from '@/lib/follows/rules'

/** Toggle the signed-in user's like on a published publication. */
export async function POST(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const auth = await requireAuth()
    if (!auth.success) return fromAppError(auth.error)
    const { id } = await params

    const publication = await prisma.publication.findFirst({
      where: { id, status: PublicationStatus.PUBLISHED, deletedAt: null },
      select: { id: true, likeCount: true },
    })
    if (!publication) return fail('المنشور غير موجود', { code: 'NOT_FOUND', status: 404 })

    const existing = await prisma.publicationLike.findUnique({
      where: { userId_publicationId: { userId: auth.context.userId, publicationId: id } },
      select: { id: true },
    })

    let liked: boolean
    let likeCount: number
    if (existing) {
      const [, updated] = await prisma.$transaction([
        prisma.publicationLike.delete({ where: { id: existing.id } }),
        prisma.publication.update({
          where: { id },
          data: { likeCount: nextLikeCount(publication.likeCount, false) },
          select: { likeCount: true },
        }),
      ])
      liked = false
      likeCount = updated.likeCount
    } else {
      try {
        const [, updated] = await prisma.$transaction([
          prisma.publicationLike.create({
            data: { userId: auth.context.userId, publicationId: id },
          }),
          prisma.publication.update({
            where: { id },
            data: { likeCount: { increment: 1 } },
            select: { likeCount: true },
          }),
        ])
        likeCount = updated.likeCount
      } catch (err) {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
          // Parallel request already liked it; counter already incremented.
          const fresh = await prisma.publication.findUnique({
            where: { id },
            select: { likeCount: true },
          })
          likeCount = fresh?.likeCount ?? publication.likeCount
        } else {
          throw err
        }
      }
      liked = true
    }

    return ok({ liked, likeCount })
  } catch (err) {
    console.error('[POST /api/publications/[id]/like]', err)
    return serverError()
  }
}
