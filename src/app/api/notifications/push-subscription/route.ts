import { NextRequest } from 'next/server'
import { z } from 'zod'
import { requireAuth } from '@/infrastructure/auth/providers/role-guard'
import { ok, badRequest, fromAppError, serverError } from '@/lib/api-response'
import { prisma } from '@/lib/prisma'
import { getVapidPublicKey, isWebPushConfigured } from '@/lib/notifications/web-push'

function isAllowedEndpoint(raw: string): boolean {
  try {
    const parsed = new URL(raw)
    if (parsed.protocol === 'https:') return true
    if (
      process.env.NODE_ENV !== 'production' &&
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
    ) {
      return true
    }
    return false
  } catch {
    return false
  }
}

const subscribeSchema = z.object({
  endpoint: z
    .string()
    .trim()
    .min(1)
    .max(2048)
    .refine(isAllowedEndpoint, 'Invalid push endpoint URL'),
  keys: z.object({
    p256dh: z.string().trim().min(1).max(512),
    auth: z.string().trim().min(1).max(512),
  }),
})

const unsubscribeSchema = z.object({
  endpoint: z.string().trim().min(1).max(2048).optional(),
})

export async function GET(req: NextRequest) {
  try {
    const auth = await requireAuth()
    if (!auth.success) return fromAppError(auth.error)

    const configured = isWebPushConfigured()
    const publicKey = configured ? getVapidPublicKey() : null
    const endpoint = req.nextUrl.searchParams.get('endpoint')?.trim() || undefined

    const existing = await prisma.pushSubscription.findFirst({
      where: {
        userId: auth.context.userId,
        ...(endpoint ? { endpoint } : {}),
      },
      select: { id: true },
    })

    return ok({
      configured,
      publicKey,
      subscribed: Boolean(existing),
    })
  } catch (err) {
    console.error('[GET /api/notifications/push-subscription]', err)
    return serverError()
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAuth()
    if (!auth.success) return fromAppError(auth.error)

    const rawBody = await req.json().catch(() => null)
    const parsed = subscribeSchema.safeParse(rawBody)
    if (!parsed.success) {
      return badRequest('Invalid push subscription payload')
    }

    const userAgent = req.headers.get('user-agent')?.slice(0, 256) ?? null
    const { endpoint, keys } = parsed.data

    await prisma.pushSubscription.upsert({
      where: { endpoint },
      create: {
        userId: auth.context.userId,
        endpoint,
        p256dh: keys.p256dh,
        auth: keys.auth,
        userAgent,
      },
      update: {
        userId: auth.context.userId,
        p256dh: keys.p256dh,
        auth: keys.auth,
        userAgent,
      },
    })

    return ok({
      subscribed: true,
      configured: isWebPushConfigured(),
    })
  } catch (err) {
    console.error('[POST /api/notifications/push-subscription]', err)
    return serverError()
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const auth = await requireAuth()
    if (!auth.success) return fromAppError(auth.error)

    const rawBody = await req.json().catch(() => ({}))
    const parsed = unsubscribeSchema.safeParse(rawBody ?? {})
    if (!parsed.success) {
      return badRequest('Invalid unsubscribe payload')
    }

    const result = await prisma.pushSubscription.deleteMany({
      where: {
        userId: auth.context.userId,
        ...(parsed.data.endpoint ? { endpoint: parsed.data.endpoint } : {}),
      },
    })

    return ok({ removed: result.count })
  } catch (err) {
    console.error('[DELETE /api/notifications/push-subscription]', err)
    return serverError()
  }
}
