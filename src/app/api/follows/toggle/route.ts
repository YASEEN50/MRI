import { NextRequest } from 'next/server'
import { z } from 'zod'
import { requireAuth } from '@/infrastructure/auth/providers/role-guard'
import { ok, fromAppError, serverError, fail } from '@/lib/api-response'
import { toggleFollow } from '@/lib/follows/service'

const Schema = z.object({
  targetType: z.enum(['DOCTOR', 'FACILITY']),
  targetId: z.string().min(1).max(100),
})

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAuth()
    if (!auth.success) return fromAppError(auth.error)

    const parsed = Schema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) return fail('بيانات غير صحيحة', { code: 'BAD_REQUEST', status: 400 })

    const result = await toggleFollow({
      followerUserId: auth.context.userId,
      targetType: parsed.data.targetType,
      targetId: parsed.data.targetId,
    })
    if (!result.ok) {
      return result.code === 'SELF_FOLLOW'
        ? fail('لا يمكنك متابعة صفحتك', { code: 'SELF_FOLLOW', status: 400 })
        : fail('الصفحة غير موجودة', { code: 'NOT_FOUND', status: 404 })
    }
    return ok({ following: result.following, followerCount: result.followerCount })
  } catch (err) {
    console.error('[POST /api/follows/toggle]', err)
    return serverError()
  }
}
