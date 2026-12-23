import { NextRequest } from 'next/server'
import { z } from 'zod'
import { requireAuth } from '@/infrastructure/auth/providers/role-guard'
import { ok, fromAppError, serverError, fail } from '@/lib/api-response'
import {
  getFollowNotificationSettings,
  updateFollowNotificationSettings,
} from '@/lib/follows/service'

const Schema = z.object({
  mutedAll: z.boolean().optional(),
  notifyPublications: z.boolean().optional(),
  notifyAvailability: z.boolean().optional(),
})

export async function GET() {
  try {
    const auth = await requireAuth()
    if (!auth.success) return fromAppError(auth.error)
    return ok(await getFollowNotificationSettings(auth.context.userId))
  } catch (err) {
    console.error('[GET /api/follows/settings]', err)
    return serverError()
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const auth = await requireAuth()
    if (!auth.success) return fromAppError(auth.error)

    const parsed = Schema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) return fail('بيانات غير صحيحة', { code: 'BAD_REQUEST', status: 400 })

    return ok(await updateFollowNotificationSettings(auth.context.userId, parsed.data))
  } catch (err) {
    console.error('[PATCH /api/follows/settings]', err)
    return serverError()
  }
}
