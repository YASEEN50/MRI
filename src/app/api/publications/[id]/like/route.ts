import { NextRequest } from 'next/server'
import { requireAuth } from '@/infrastructure/auth/providers/role-guard'
import { ok, fromAppError, serverError, fail } from '@/lib/api-response'
import { togglePublicationLike } from '@/lib/follows/service'

/** Toggle the signed-in user's like on a published publication. */
export async function POST(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const auth = await requireAuth()
    if (!auth.success) return fromAppError(auth.error)
    const { id } = await params

    const result = await togglePublicationLike({
      userId: auth.context.userId,
      publicationId: id,
    })
    if (!result.ok) return fail('المنشور غير موجود', { code: 'NOT_FOUND', status: 404 })
    return ok({ liked: result.liked, likeCount: result.likeCount })
  } catch (err) {
    console.error('[POST /api/publications/[id]/like]', err)
    return serverError()
  }
}
