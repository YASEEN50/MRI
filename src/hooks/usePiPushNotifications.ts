'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useSession } from 'next-auth/react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useAppLocale } from '@/hooks/useAppLocale'
import { isPiBrowser } from '@/lib/pi/pi-auth-client'
import { notificationActionPath } from '@/lib/notifications/routes'
import { localizeNotification } from '@/lib/notifications/localize'
import {
  isPushEnabledByUser,
  isPushSupported,
  loadSeenPushIds,
  PI_PUSH_POLL_HIDDEN_MS,
  PI_PUSH_POLL_VISIBLE_MS,
  saveSeenPushIds,
  setPushEnabledByUser,
} from '@/lib/notifications/push-config'
import {
  emitPushStateChanged,
  ensureWebPushSubscription,
  fetchWebPushStatus,
  isWebPushBrowserSupported,
  registerNotificationServiceWorker,
  unsubscribeWebPush,
  WEB_PUSH_STATE_EVENT,
} from '@/lib/notifications/web-push-client'

interface FeedNotification {
  id: string
  title: string
  body: string
  type: string
  createdAt: string
  data?: unknown
}

export interface UsePiPushOptions {
  enablePolling?: boolean
}

export function usePiPushNotifications(options: UsePiPushOptions = {}) {
  const { enablePolling = true } = options
  const { data: session, status } = useSession()
  const { locale, dir } = useAppLocale()
  const t = useTranslations('notifications')
  const router = useRouter()
  const [inPi, setInPi] = useState(false)
  const [permission, setPermission] = useState<NotificationPermission | 'unsupported'>('default')
  const [pushEnabled, setPushEnabled] = useState(true)
  const [webPushSupported, setWebPushSupported] = useState(false)
  const [webPushConfigured, setWebPushConfigured] = useState(false)
  const [webPushSubscribed, setWebPushSubscribed] = useState(false)
  const [webPushPublicKey, setWebPushPublicKey] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const sinceRef = useRef<string | null>(null)
  const seenRef = useRef<Set<string>>(loadSeenPushIds())

  const syncLocalState = useCallback(() => {
    setInPi(isPiBrowser())
    setPushEnabled(isPushEnabledByUser())
    setWebPushSupported(isWebPushBrowserSupported())
    if (isPushSupported()) {
      setPermission(Notification.permission)
    } else {
      setPermission('unsupported')
    }
  }, [])

  useEffect(() => {
    syncLocalState()
    const onStateChange = () => syncLocalState()
    window.addEventListener(WEB_PUSH_STATE_EVENT, onStateChange)
    return () => window.removeEventListener(WEB_PUSH_STATE_EVENT, onStateChange)
  }, [syncLocalState])

  // Register Service Worker, inspect VAPID configuration, and sync subscription when granted
  useEffect(() => {
    if (status !== 'authenticated' || !webPushSupported) return
    let cancelled = false

    const initWebPush = async () => {
      await registerNotificationServiceWorker()
      const serverStatus = await fetchWebPushStatus()
      if (cancelled || !serverStatus) return

      setWebPushConfigured(serverStatus.configured)
      setWebPushPublicKey(serverStatus.publicKey)
      setWebPushSubscribed(serverStatus.subscribed)

      if (
        serverStatus.configured &&
        serverStatus.publicKey &&
        isPushEnabledByUser() &&
        isPushSupported() &&
        Notification.permission === 'granted'
      ) {
        const result = await ensureWebPushSubscription(serverStatus.publicKey)
        if (!cancelled) {
          setWebPushSubscribed(result.status === 'subscribed')
        }
      }
    }

    void initWebPush()

    const onSwMessage = (event: MessageEvent) => {
      if (event.data?.type === 'NOTIFICATION_RECEIVED') {
        window.dispatchEvent(new CustomEvent('mri:notifications-updated'))
      }
    }
    navigator.serviceWorker.addEventListener('message', onSwMessage)

    return () => {
      cancelled = true
      navigator.serviceWorker.removeEventListener('message', onSwMessage)
    }
  }, [status, webPushSupported])

  const showBrowserNotification = useCallback(
    (n: FeedNotification) => {
      if (!isPushSupported() || Notification.permission !== 'granted') return
      if (seenRef.current.has(n.id)) return

      seenRef.current.add(n.id)
      saveSeenPushIds(seenRef.current)

      try {
        const localized = localizeNotification(n, t, (k) => t.has(k))
        const notification = new Notification(localized.title, {
          body: localized.body,
          tag: n.id,
          icon: '/favicon.svg',
          lang: locale,
          dir: dir === 'rtl' ? 'rtl' : 'ltr',
          data: { id: n.id, type: n.type, payload: n.data },
        })

        notification.onclick = () => {
          window.focus()
          notification.close()
          const href = notificationActionPath(n.type, n.data, session?.user?.role)
          if (href) router.push(href)
        }
      } catch {
        /* Pi Browser may block in some contexts */
      }
    },
    [router, session?.user?.role, t, locale, dir],
  )

  const poll = useCallback(async () => {
    if (!enablePolling || status !== 'authenticated' || !inPi || !pushEnabled) return
    if (!isPushSupported() || Notification.permission !== 'granted') return

    try {
      const hadSince = !!sinceRef.current
      const params = new URLSearchParams({ limit: '20' })
      if (sinceRef.current) params.set('since', sinceRef.current)

      const res = await fetch(`/api/notifications?${params}`, { cache: 'no-store' })
      const json = await res.json()
      const items: FeedNotification[] = json.data ?? []
      if (items.length === 0) return

      const latestAt = items.reduce((a, b) =>
        new Date(a.createdAt) > new Date(b.createdAt) ? a : b,
      ).createdAt

      if (!hadSince) {
        items.forEach((n) => seenRef.current.add(n.id))
        saveSeenPushIds(seenRef.current)
        sinceRef.current = latestAt
        return
      }

      const fresh = items.filter((n) => !seenRef.current.has(n.id))
      if (fresh.length > 0) {
        fresh.forEach(showBrowserNotification)
        window.dispatchEvent(new CustomEvent('mri:notifications-updated'))
      }
      sinceRef.current = latestAt
    } catch {
      /* ignore poll errors */
    }
  }, [enablePolling, status, inPi, pushEnabled, showBrowserNotification])

  useEffect(() => {
    if (!enablePolling || status !== 'authenticated' || !inPi || !pushEnabled) return
    if (!isPushSupported() || Notification.permission !== 'granted') return

    let intervalId: number | undefined

    const schedule = () => {
      if (intervalId) clearInterval(intervalId)
      const ms = document.hidden ? PI_PUSH_POLL_HIDDEN_MS : PI_PUSH_POLL_VISIBLE_MS
      intervalId = window.setInterval(() => void poll(), ms)
    }

    void poll()
    schedule()

    const onVisibility = () => {
      schedule()
      void poll()
    }
    document.addEventListener('visibilitychange', onVisibility)

    return () => {
      if (intervalId) clearInterval(intervalId)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [enablePolling, status, inPi, pushEnabled, poll])

  async function requestPermission(): Promise<boolean> {
    if (!isPushSupported()) return false
    setBusy(true)
    try {
      const result = Notification.permission === 'granted'
        ? 'granted'
        : await Notification.requestPermission()
      setPermission(result)
      if (result === 'granted') {
        setPushEnabledByUser(true)
        setPushEnabled(true)
        sinceRef.current = null
        seenRef.current = loadSeenPushIds()

        if (webPushSupported && webPushConfigured) {
          const subResult = await ensureWebPushSubscription(webPushPublicKey ?? undefined)
          setWebPushSubscribed(subResult.status === 'subscribed')
        }
        emitPushStateChanged()
        if (inPi && enablePolling) void poll()
      }
      return result === 'granted'
    } finally {
      setBusy(false)
    }
  }

  function disablePush() {
    setPushEnabledByUser(false)
    setPushEnabled(false)
    setWebPushSubscribed(false)
    if (webPushSupported) {
      void unsubscribeWebPush()
    }
    emitPushStateChanged()
  }

  return {
    inPi,
    permission,
    pushEnabled,
    pushSupported: permission !== 'unsupported',
    webPushSupported,
    webPushConfigured,
    webPushSubscribed,
    busy,
    canPrompt:
      status === 'authenticated' &&
      (inPi || webPushConfigured) &&
      permission === 'default' &&
      pushEnabled,
    requestPermission,
    disablePush,
  }
}
