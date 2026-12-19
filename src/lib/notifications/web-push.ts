// Server-side Web Push sender using VAPID keys.
// Gracefully skips when VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY are not configured.

import type { PrismaClient } from '@prisma/client'
import { notificationActionPath } from './routes'
import { normalizePushUrl } from './web-push-client'

export interface PushNotificationInput {
  id?: string
  userId: string
  title: string
  body: string
  type: string
  data?: unknown
}

export interface WebPushSendResult {
  sent: number
  removed: number
  skipped: boolean
}

let vapidConfiguredForKey = ''

function resolveVapidConfig(): { publicKey: string; privateKey: string; subject: string } | null {
  const publicKey = process.env.VAPID_PUBLIC_KEY?.trim() ?? ''
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim() ?? ''
  if (!publicKey || !privateKey) return null

  const envSubject = process.env.VAPID_SUBJECT?.trim()
  if (envSubject && (envSubject.startsWith('mailto:') || envSubject.startsWith('https://'))) {
    return { publicKey, privateKey, subject: envSubject }
  }

  const emailFrom = process.env.EMAIL_FROM?.trim()
  if (emailFrom && emailFrom.includes('@')) {
    return { publicKey, privateKey, subject: `mailto:${emailFrom}` }
  }

  const appUrl = process.env.NEXT_PUBLIC_APP_URL?.trim()
  if (appUrl && appUrl.startsWith('https://')) {
    return { publicKey, privateKey, subject: appUrl }
  }

  return { publicKey, privateKey, subject: 'mailto:support@localhost' }
}

export function getVapidPublicKey(): string | null {
  return resolveVapidConfig()?.publicKey ?? null
}

export function isWebPushConfigured(): boolean {
  return resolveVapidConfig() !== null
}

async function getConfiguredWebPushClient() {
  const cfg = resolveVapidConfig()
  if (!cfg) return null

  const mod = await import('web-push')
  const webpush = mod.default ?? mod
  const fingerprint = `${cfg.publicKey}:${cfg.subject}`
  if (vapidConfiguredForKey !== fingerprint) {
    webpush.setVapidDetails(cfg.subject, cfg.publicKey, cfg.privateKey)
    vapidConfiguredForKey = fingerprint
  }
  return webpush
}

function getErrorStatusCode(err: unknown): number | null {
  if (!err || typeof err !== 'object') return null
  const code = (err as { statusCode?: unknown }).statusCode
  return typeof code === 'number' ? code : null
}

function buildPayload(input: PushNotificationInput, role?: string): string {
  const rawPath = notificationActionPath(input.type, input.data, role)
  const url = normalizePushUrl(rawPath)
  const tag = input.id ? input.id : `${input.type}:${Date.now()}`

  return JSON.stringify({
    title: input.title,
    body: input.body,
    url,
    tag,
    icon: '/favicon.svg',
    badge: '/favicon.svg',
  })
}

export async function dispatchWebPushForNotification(
  client: PrismaClient,
  input: PushNotificationInput,
): Promise<WebPushSendResult> {
  return dispatchWebPushForMany(client, [input])
}

export async function dispatchWebPushForMany(
  client: PrismaClient,
  inputs: PushNotificationInput[],
): Promise<WebPushSendResult> {
  if (!isWebPushConfigured() || inputs.length === 0) {
    return { sent: 0, removed: 0, skipped: true }
  }

  const userIds = Array.from(new Set(inputs.map((i) => i.userId).filter(Boolean)))
  if (userIds.length === 0) {
    return { sent: 0, removed: 0, skipped: true }
  }

  try {
    const subscriptions = await client.pushSubscription.findMany({
      where: { userId: { in: userIds } },
      select: {
        id: true,
        userId: true,
        endpoint: true,
        p256dh: true,
        auth: true,
        user: { select: { role: true } },
      },
    })

    if (subscriptions.length === 0) {
      return { sent: 0, removed: 0, skipped: false }
    }

    const webpush = await getConfiguredWebPushClient()
    if (!webpush) {
      return { sent: 0, removed: 0, skipped: true }
    }

    const byUser = new Map<string, typeof subscriptions>()
    for (const sub of subscriptions) {
      const list = byUser.get(sub.userId) ?? []
      list.push(sub)
      byUser.set(sub.userId, list)
    }

    const staleIds = new Set<string>()
    let sent = 0
    const jobs: Promise<void>[] = []

    for (const item of inputs) {
      const userSubs = byUser.get(item.userId)
      if (!userSubs || userSubs.length === 0) continue

      const payload = buildPayload(item, userSubs[0].user?.role)

      for (const sub of userSubs) {
        jobs.push(
          webpush
            .sendNotification(
              {
                endpoint: sub.endpoint,
                keys: { p256dh: sub.p256dh, auth: sub.auth },
              },
              payload,
              { TTL: 86_400, urgency: 'high' },
            )
            .then(() => {
              sent += 1
            })
            .catch((err: unknown) => {
              const statusCode = getErrorStatusCode(err)
              if (statusCode === 404 || statusCode === 410) {
                staleIds.add(sub.id)
              } else {
                console.error('[web-push] delivery failed:', statusCode ?? err)
              }
            }),
        )
      }
    }

    await Promise.allSettled(jobs)

    if (staleIds.size > 0) {
      await client.pushSubscription
        .deleteMany({ where: { id: { in: Array.from(staleIds) } } })
        .catch(() => undefined)
    }

    return { sent, removed: staleIds.size, skipped: false }
  } catch (err) {
    console.error('[web-push] dispatch error:', err)
    return { sent: 0, removed: 0, skipped: false }
  }
}
