/** Client-side helpers for Web Push (Service Worker + PushManager) */

export const WEB_PUSH_STATE_EVENT = 'mri:push-state-changed'
export const SERVICE_WORKER_PATH = '/sw.js'

export interface WebPushServerStatus {
  configured: boolean
  publicKey: string | null
  subscribed: boolean
}

export type EnsureSubscriptionResult =
  | { status: 'subscribed'; endpoint: string }
  | { status: 'unconfigured' | 'unsupported' | 'denied' | 'default' | 'error' }

export function isWebPushBrowserSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  )
}

/** Rejects external URLs, protocol-relative URLs, and non-path schemes. */
export function normalizePushUrl(raw?: string | null): string {
  if (typeof raw !== 'string') return '/notifications'
  const trimmed = raw.trim()
  if (!trimmed || !trimmed.startsWith('/') || trimmed.startsWith('//')) {
    return '/notifications'
  }
  return trimmed
}

/** Converts a base64url VAPID public key into an ArrayBuffer-backed Uint8Array. */
export function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const clean = base64String.trim()
  const padding = '='.repeat((4 - (clean.length % 4)) % 4)
  const base64 = (clean + padding).replace(/-/g, '+').replace(/_/g, '/')
  const rawData = globalThis.atob(base64)
  const buffer = new ArrayBuffer(rawData.length)
  const output = new Uint8Array(buffer)
  for (let i = 0; i < rawData.length; i++) {
    output[i] = rawData.charCodeAt(i)
  }
  return output
}

export function emitPushStateChanged(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(WEB_PUSH_STATE_EVENT))
  }
}

export async function registerNotificationServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (!isWebPushBrowserSupported()) return null
  try {
    return await navigator.serviceWorker.register(SERVICE_WORKER_PATH, { scope: '/' })
  } catch {
    return null
  }
}

export async function fetchWebPushStatus(endpoint?: string): Promise<WebPushServerStatus | null> {
  try {
    const qs = endpoint ? `?endpoint=${encodeURIComponent(endpoint)}` : ''
    const res = await fetch(`/api/notifications/push-subscription${qs}`, { cache: 'no-store' })
    if (!res.ok) return null
    const json = await res.json()
    const data = json?.data
    if (!data || typeof data !== 'object') return null
    return {
      configured: Boolean(data.configured),
      publicKey: typeof data.publicKey === 'string' && data.publicKey.trim() ? data.publicKey : null,
      subscribed: Boolean(data.subscribed),
    }
  } catch {
    return null
  }
}

export async function ensureWebPushSubscription(publicKeyOverride?: string): Promise<EnsureSubscriptionResult> {
  if (!isWebPushBrowserSupported()) return { status: 'unsupported' }
  if (Notification.permission === 'denied') return { status: 'denied' }
  if (Notification.permission !== 'granted') return { status: 'default' }

  try {
    const registration = await registerNotificationServiceWorker()
    if (!registration) return { status: 'unsupported' }

    const readyReg = await navigator.serviceWorker.ready
    let publicKey = publicKeyOverride?.trim() || ''
    if (!publicKey) {
      const serverStatus = await fetchWebPushStatus()
      if (!serverStatus?.configured || !serverStatus.publicKey) {
        return { status: 'unconfigured' }
      }
      publicKey = serverStatus.publicKey
    }

    let subscription = await readyReg.pushManager.getSubscription()
    if (!subscription) {
      subscription = await readyReg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey),
      })
    }

    const serialized = subscription.toJSON()
    if (!serialized.endpoint || !serialized.keys?.p256dh || !serialized.keys?.auth) {
      return { status: 'error' }
    }

    const res = await fetch('/api/notifications/push-subscription', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        endpoint: serialized.endpoint,
        keys: {
          p256dh: serialized.keys.p256dh,
          auth: serialized.keys.auth,
        },
      }),
    })

    if (!res.ok) return { status: 'error' }
    return { status: 'subscribed', endpoint: serialized.endpoint }
  } catch {
    return { status: 'error' }
  }
}

export async function unsubscribeWebPush(): Promise<boolean> {
  if (!isWebPushBrowserSupported()) return false
  try {
    const registration = await navigator.serviceWorker.getRegistration(SERVICE_WORKER_PATH)
    const subscription = registration ? await registration.pushManager.getSubscription() : null
    const endpoint = subscription?.endpoint

    if (subscription) {
      await subscription.unsubscribe().catch(() => false)
    }

    await fetch('/api/notifications/push-subscription', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(endpoint ? { endpoint } : {}),
    }).catch(() => undefined)

    return true
  } catch {
    return false
  }
}
