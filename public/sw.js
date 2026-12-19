/* Service Worker for background Web Push notifications (no fetch caching) */

function safeTargetUrl(raw) {
  if (typeof raw !== 'string') return '/notifications'
  const trimmed = raw.trim()
  if (!trimmed || !trimmed.startsWith('/') || trimmed.startsWith('//')) {
    return '/notifications'
  }
  return trimmed
}

self.addEventListener('install', () => {
  self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim())
})

self.addEventListener('push', (event) => {
  let payload = {
    title: 'MRI',
    body: '',
    url: '/notifications',
    tag: 'mri-notification',
    icon: '/favicon.svg',
    badge: '/favicon.svg',
  }

  if (event.data) {
    try {
      const parsed = event.data.json()
      if (parsed && typeof parsed === 'object') {
        payload = {
          title: typeof parsed.title === 'string' && parsed.title.trim() ? parsed.title : payload.title,
          body: typeof parsed.body === 'string' ? parsed.body : '',
          url: safeTargetUrl(parsed.url),
          tag: typeof parsed.tag === 'string' && parsed.tag.trim() ? parsed.tag : payload.tag,
          icon: typeof parsed.icon === 'string' && parsed.icon.startsWith('/') ? parsed.icon : '/favicon.svg',
          badge: typeof parsed.badge === 'string' && parsed.badge.startsWith('/') ? parsed.badge : '/favicon.svg',
        }
      }
    } catch {
      const text = event.data.text()
      if (text) payload.body = text
    }
  }

  const options = {
    body: payload.body,
    icon: payload.icon,
    badge: payload.badge,
    tag: payload.tag,
    renotify: false,
    data: { url: payload.url },
  }

  const notifyClients = self.clients
    .matchAll({ type: 'window', includeUncontrolled: true })
    .then((clientList) => {
      for (const client of clientList) {
        try {
          client.postMessage({ type: 'NOTIFICATION_RECEIVED', url: payload.url })
        } catch {
          /* ignore */
        }
      }
    })

  event.waitUntil(Promise.all([self.registration.showNotification(payload.title, options), notifyClients]))
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const targetUrl = safeTargetUrl(event.notification && event.notification.data ? event.notification.data.url : null)

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      const absoluteTarget = new URL(targetUrl, self.location.origin).href

      for (const client of clientList) {
        try {
          const clientUrl = new URL(client.url)
          if (clientUrl.origin === self.location.origin) {
            return client.focus().then((focused) => {
              const targetClient = focused || client
              if (targetClient && 'navigate' in targetClient) {
                return targetClient.navigate(absoluteTarget)
              }
              return undefined
            })
          }
        } catch {
          /* ignore malformed client URL */
        }
      }

      if (self.clients.openWindow) {
        return self.clients.openWindow(absoluteTarget)
      }
      return undefined
    }),
  )
})
