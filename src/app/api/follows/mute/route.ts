import { NextRequest } from 'next/server'
import { z } from 'zod'
import { requireAuth } from '@/infrastructure/auth/providers/role-guard'
import { ok, fromAppError, serverError, fail } from '@/lib/api-response'
import { setFollowMuted } from '@/lib/follows/service'

const Schema = z.object({
  targetType: z.enum(['DOCTOR', 'FACILITY']),
  targetId: z.string().min(1).max(100),
  muted: z.boolean(),
})

export async function PATCH(req: NextRequest) {
  try {
    const auth = await requireAuth()
    if (!auth.success) return fromAppError(auth.error)

    const parsed = Schema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) return fail('بيانات غير صحيحة', { code: 'BAD_REQUEST', status: 400 })

    const updated = await setFollowMuted({
      followerUserId: auth.context.userId,
      targetType: parsed.data.targetType,
      targetId: parsed.data.targetId,
      muted: parsed.data.muted,
    })
    if (!updated) return fail('أنت لا تتابع هذه الصفحة', { code: 'NOT_FOUND', status: 404 })
    return ok({ muted: parsed.data.muted })
  } catch (err) {
    console.error('[PATCH /api/follows/mute]', err)
    return serverError()
  }
}
