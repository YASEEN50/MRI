'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useSession } from 'next-auth/react'
import { useTranslations } from 'next-intl'
import Navbar from '@/components/common/Navbar'
import { useAppLocale } from '@/hooks/useAppLocale'
import { usePiPushNotifications } from '@/hooks/usePiPushNotifications'
import { notificationActionPath } from '@/lib/notifications/routes'
import { getNotificationIcon, localizeNotification } from '@/lib/notifications/localize'

interface NotificationItem {
  id: string
  title: string
  body: string
  type: string
  isRead: boolean
  createdAt: string
  data?: unknown
}

type FilterMode = 'all' | 'unread'

const PAGE_SIZE = 20

function notifyBellSync() {
  window.dispatchEvent(new CustomEvent('mri:notifications-updated'))
}

export default function NotificationsPage() {
  const { data: session, status } = useSession()
  const { dateLocale } = useAppLocale()
  const t = useTranslations('notifications')
  const router = useRouter()
  const push = usePiPushNotifications({ enablePolling: false })

  const [filter, setFilter] = useState<FilterMode>('all')
  const [items, setItems] = useState<NotificationItem[]>([])
  const [total, setTotal] = useState(0)
  const [unreadCount, setUnreadCount] = useState(0)
  const [page, setPage] = useState(1)
  const [hasMore, setHasMore] = useState(false)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busyAll, setBusyAll] = useState(false)
  const [confirmClearRead, setConfirmClearRead] = useState(false)

  const fetchPage = useCallback(
    async (targetPage: number, mode: FilterMode, append: boolean) => {
      if (append) setLoadingMore(true)
      else setLoading(true)
      setError(null)
      try {
        const params = new URLSearchParams({
          page: String(targetPage),
          limit: String(PAGE_SIZE),
        })
        if (mode === 'unread') params.set('unread', '1')
        const res = await fetch(`/api/notifications?${params}`, { cache: 'no-store' })
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        const json = await res.json()
        const rows: NotificationItem[] = json.data ?? []
        setItems((prev) => {
          if (!append) return rows
          const seen = new Set(prev.map((n) => n.id))
          return [...prev, ...rows.filter((n) => !seen.has(n.id))]
        })
        setTotal(typeof json.meta?.total === 'number' ? json.meta.total : rows.length)
        setUnreadCount(
          typeof json.meta?.unreadCount === 'number'
            ? json.meta.unreadCount
            : rows.filter((n) => !n.isRead).length,
        )
        setHasMore(Boolean(json.meta?.hasMore))
        setPage(targetPage)
      } catch {
        setError(t('ui.errorLoad'))
      } finally {
        setLoading(false)
        setLoadingMore(false)
      }
    },
    [t],
  )

  useEffect(() => {
    if (status !== 'authenticated') return
    setConfirmClearRead(false)
    void fetchPage(1, filter, false)
  }, [status, filter, fetchPage])

  useEffect(() => {
    if (status !== 'authenticated') return
    const onUpdated = () => {
      void fetchPage(1, filter, false)
    }
    window.addEventListener('mri:notifications-updated', onUpdated)
    return () => window.removeEventListener('mri:notifications-updated', onUpdated)
  }, [status, filter, fetchPage])

  async function markRead(item: NotificationItem) {
    if (item.isRead) return
    try {
      const res = await fetch(`/api/notifications/${item.id}`, { method: 'PATCH' })
      if (!res.ok) return
      setUnreadCount((prev) => Math.max(0, prev - 1))
      if (filter === 'unread') {
        setItems((prev) => prev.filter((n) => n.id !== item.id))
        setTotal((prev) => Math.max(0, prev - 1))
      } else {
        setItems((prev) => prev.map((n) => (n.id === item.id ? { ...n, isRead: true } : n)))
      }
      notifyBellSync()
    } catch {}
  }

  async function markAllRead() {
    if (busyAll || unreadCount === 0) return
    setBusyAll(true)
    try {
      const res = await fetch('/api/notifications', { method: 'PATCH' })
      if (!res.ok) return
      setUnreadCount(0)
      if (filter === 'unread') {
        setItems([])
        setTotal(0)
        setHasMore(false)
      } else {
        setItems((prev) => prev.map((n) => ({ ...n, isRead: true })))
      }
      notifyBellSync()
    } catch {} finally {
      setBusyAll(false)
    }
  }

  async function clearRead() {
    if (busyAll) return
    setBusyAll(true)
    try {
      const res = await fetch('/api/notifications', { method: 'DELETE' })
      if (!res.ok) return
      setConfirmClearRead(false)
      await fetchPage(1, filter, false)
      notifyBellSync()
    } catch {} finally {
      setBusyAll(false)
    }
  }

  async function deleteItem(item: NotificationItem, e: React.MouseEvent) {
    e.stopPropagation()
    try {
      const res = await fetch(`/api/notifications/${item.id}`, { method: 'DELETE' })
      if (!res.ok) return
      setItems((prev) => prev.filter((n) => n.id !== item.id))
      setTotal((prev) => Math.max(0, prev - 1))
      if (!item.isRead) setUnreadCount((prev) => Math.max(0, prev - 1))
      notifyBellSync()
    } catch {}
  }

  async function handleOpen(item: NotificationItem) {
    if (!item.isRead) await markRead(item)
    const href = notificationActionPath(item.type, item.data, session?.user?.role)
    if (href) router.push(href)
  }

  const hasReadItems = filter === 'all' && items.some((n) => n.isRead)

  return (
    <div className="min-h-screen bg-background text-slate-100">
      <Navbar />

      <main className="max-w-4xl mx-auto px-4 sm:px-6 py-8">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between mb-6">
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold text-white">{t('ui.pageTitle')}</h1>
            <p className="text-sm text-slate-400 mt-1">{t('ui.pageSubtitle')}</p>
          </div>
          {status === 'authenticated' && (
            <div className="flex flex-wrap items-center gap-2">
              {(push.webPushConfigured || push.inPi) && push.pushSupported && (
                push.permission === 'denied' ? (
                  <span className="px-3 py-2 rounded-xl text-xs font-medium bg-amber-500/10 text-amber-300 border border-amber-500/25">
                    {t('webPush.deniedHint')}
                  </span>
                ) : push.permission === 'granted' && push.pushEnabled ? (
                  <button
                    type="button"
                    disabled={push.busy}
                    onClick={push.disablePush}
                    className="px-3.5 py-2 rounded-xl text-xs sm:text-sm font-medium bg-teal-500/15 text-teal-300 border border-teal-500/30 hover:bg-teal-500/25 disabled:opacity-50 transition-colors"
                  >
                    {t('webPush.activeLabel')}
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={push.busy}
                    onClick={() => void push.requestPermission()}
                    className="px-3.5 py-2 rounded-xl text-xs sm:text-sm font-medium bg-white/5 text-slate-200 border border-white/15 hover:border-teal-500/40 hover:text-teal-300 disabled:opacity-50 transition-colors"
                  >
                    {t('webPush.enableLabel')}
                  </button>
                )
              )}
              {unreadCount > 0 && (
                <button
                  type="button"
                  disabled={busyAll}
                  onClick={() => void markAllRead()}
                  className="px-3.5 py-2 rounded-xl text-xs sm:text-sm font-medium bg-primary/15 text-accent border border-primary/30 hover:bg-primary/25 disabled:opacity-50 transition-colors"
                >
                  {t('ui.markAllRead')}
                </button>
              )}
              {hasReadItems && !confirmClearRead && (
                <button
                  type="button"
                  disabled={busyAll}
                  onClick={() => setConfirmClearRead(true)}
                  className="px-3.5 py-2 rounded-xl text-xs sm:text-sm font-medium bg-white/5 text-slate-300 border border-white/10 hover:text-red-300 hover:border-red-500/30 disabled:opacity-50 transition-colors"
                >
                  {t('ui.clearRead')}
                </button>
              )}
              {confirmClearRead && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={busyAll}
                    onClick={() => void clearRead()}
                    className="px-3.5 py-2 rounded-xl text-xs sm:text-sm font-medium bg-red-500/20 text-red-300 border border-red-500/40 hover:bg-red-500/30 disabled:opacity-50 transition-colors"
                  >
                    {t('ui.clearReadConfirm')}
                  </button>
                  <button
                    type="button"
                    disabled={busyAll}
                    onClick={() => setConfirmClearRead(false)}
                    className="px-3 py-2 rounded-xl text-xs sm:text-sm font-medium bg-white/5 text-slate-300 border border-white/10 hover:bg-white/10 transition-colors"
                  >
                    {t('ui.cancel')}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {status === 'loading' ? (
          <div className="bg-surface-elevated border border-white/10 rounded-2xl p-10 text-center text-slate-400 text-sm">
            {t('ui.loading')}
          </div>
        ) : status === 'unauthenticated' ? (
          <div className="bg-surface-elevated border border-white/10 rounded-2xl p-10 text-center">
            <p className="text-slate-300 text-sm mb-4">{t('ui.signInRequired')}</p>
            <Link
              href="/login?site=full"
              className="inline-flex items-center justify-center px-5 py-2.5 rounded-xl bg-primary text-white text-sm font-medium hover:bg-primary/90 transition-colors"
            >
              {t('ui.signInButton')}
            </Link>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <div className="inline-flex rounded-xl bg-surface-elevated border border-white/10 p-1 gap-1">
                <button
                  type="button"
                  onClick={() => setFilter('all')}
                  className={`px-4 py-1.5 rounded-lg text-sm font-medium transition-colors ${
                    filter === 'all'
                      ? 'bg-primary text-white'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {t('ui.filterAll')}
                </button>
                <button
                  type="button"
                  onClick={() => setFilter('unread')}
                  className={`inline-flex items-center gap-2 px-4 py-1.5 rounded-lg text-sm font-medium transition-colors ${
                    filter === 'unread'
                      ? 'bg-primary text-white'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <span>{t('ui.filterUnread')}</span>
                  {unreadCount > 0 && (
                    <span className="px-1.5 py-0.5 rounded-md text-[11px] font-bold bg-red-500 text-white leading-none">
                      {unreadCount > 99 ? '99+' : unreadCount}
                    </span>
                  )}
                </button>
              </div>
              <span className="text-xs text-slate-500">
                {t('ui.totalLabel', { count: total })}
              </span>
            </div>

            {error && (
              <div className="bg-red-500/10 border border-red-500/30 rounded-2xl p-4 mb-4 flex items-center justify-between gap-4">
                <p className="text-sm text-red-300">{error}</p>
                <button
                  type="button"
                  onClick={() => void fetchPage(1, filter, false)}
                  className="px-3 py-1.5 rounded-lg text-xs font-medium bg-red-500/20 text-red-200 hover:bg-red-500/30 transition-colors shrink-0"
                >
                  {t('ui.retry')}
                </button>
              </div>
            )}

            <div className="bg-surface-elevated border border-white/10 rounded-2xl overflow-hidden divide-y divide-white/5">
              {loading ? (
                <div className="py-12 text-center text-sm text-slate-400">{t('ui.loading')}</div>
              ) : items.length === 0 ? (
                <div className="py-14 px-6 text-center">
                  <div className="text-3xl mb-3" aria-hidden>
                    🔔
                  </div>
                  <p className="text-sm font-medium text-slate-200">
                    {filter === 'unread' ? t('ui.emptyUnread') : t('ui.empty')}
                  </p>
                  {filter === 'all' && (
                    <p className="text-xs text-slate-500 mt-1">{t('ui.emptyAllHint')}</p>
                  )}
                </div>
              ) : (
                items.map((n) => {
                  const localized = localizeNotification(n, t, (k) => t.has(k))
                  const href = notificationActionPath(n.type, n.data, session?.user?.role)
                  return (
                    <div
                      key={n.id}
                      onClick={() => void handleOpen(n)}
                      className={`px-4 sm:px-5 py-4 transition-colors ${
                        !n.isRead ? 'bg-primary/5' : ''
                      } ${href ? 'cursor-pointer hover:bg-white/[0.04]' : 'hover:bg-white/[0.02]'}`}
                    >
                      <div className="flex items-start gap-3 sm:gap-4">
                        <span className="text-xl flex-shrink-0 mt-0.5" aria-hidden>
                          {getNotificationIcon(n.type)}
                        </span>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2">
                            {!n.isRead && (
                              <span className="w-2 h-2 rounded-full bg-accent flex-shrink-0" />
                            )}
                            <p className="text-sm sm:text-base font-medium text-white break-words">
                              {localized.title}
                            </p>
                          </div>
                          <p className="text-xs sm:text-sm text-slate-400 mt-1 leading-relaxed break-words">
                            {localized.body}
                          </p>
                          <div className="flex flex-wrap items-center gap-3 mt-2 text-xs text-slate-500">
                            <span>
                              {new Date(n.createdAt).toLocaleString(dateLocale, {
                                dateStyle: 'medium',
                                timeStyle: 'short',
                              })}
                            </span>
                            {href && (
                              <span className="text-accent font-medium">{t('ui.openAction')}</span>
                            )}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 flex-shrink-0">
                          {!n.isRead && (
                            <button
                              type="button"
                              aria-label={t('ui.markReadAria')}
                              onClick={(e) => {
                                e.stopPropagation()
                                void markRead(n)
                              }}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-accent hover:bg-primary/10 transition-colors text-xs"
                            >
                              ✓
                            </button>
                          )}
                          <button
                            type="button"
                            aria-label={t('ui.deleteAria')}
                            onClick={(e) => void deleteItem(n, e)}
                            className="p-1.5 rounded-lg text-slate-500 hover:text-red-400 hover:bg-red-500/10 transition-colors text-xs"
                          >
                            ✕
                          </button>
                        </div>
                      </div>
                    </div>
                  )
                })
              )}
            </div>

            {hasMore && !loading && (
              <div className="mt-5 text-center">
                <button
                  type="button"
                  disabled={loadingMore}
                  onClick={() => void fetchPage(page + 1, filter, true)}
                  className="px-5 py-2.5 rounded-xl text-sm font-medium bg-surface-elevated border border-white/10 text-slate-200 hover:border-primary/40 hover:text-accent disabled:opacity-50 transition-colors"
                >
                  {loadingMore ? t('ui.loading') : t('ui.loadMore')}
                </button>
              </div>
            )}
          </>
        )}
      </main>
    </div>
  )
}
