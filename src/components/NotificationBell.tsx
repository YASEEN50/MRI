'use client'

import { useState, useEffect, useRef, useCallback } from 'react'
import { useSession } from 'next-auth/react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { notificationActionPath } from '@/lib/notifications/routes'
import { getNotificationIcon, localizeNotification } from '@/lib/notifications/localize'
import { isPiBrowser } from '@/lib/pi/pi-auth-client'
import { useAppLocale } from '@/hooks/useAppLocale'

interface NotificationItem {
  id:        string
  title:     string
  body:      string
  type:      string
  isRead:    boolean
  createdAt: string
  data?:     unknown
}

export default function NotificationBell() {
  const { data: session } = useSession()
  const { dateLocale } = useAppLocale()
  const t = useTranslations('notifications')
  const router = useRouter()
  const [notifications, setNotifications] = useState<NotificationItem[]>([])
  const [serverUnread, setServerUnread] = useState<number | null>(null)
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  const unread = serverUnread ?? notifications.filter((n) => !n.isRead).length

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/notifications?limit=20', { cache: 'no-store' })
      if (!res.ok) return
      const json = await res.json()
      const list: NotificationItem[] = json.data ?? []
      setNotifications(list)
      if (typeof json.meta?.unreadCount === 'number') {
        setServerUnread(json.meta.unreadCount)
      } else {
        setServerUnread(list.filter((n) => !n.isRead).length)
      }
    } catch {}
  }, [])

  useEffect(() => {
    if (!session) return
    void load()
    const intervalMs = isPiBrowser() ? 30_000 : 60_000
    const timer = setInterval(() => void load(), intervalMs)
    const onUpdated = () => void load()
    window.addEventListener('mri:notifications-updated', onUpdated)
    return () => {
      clearInterval(timer)
      window.removeEventListener('mri:notifications-updated', onUpdated)
    }
  }, [session, load])

  useEffect(() => {
    if (!open) return
    function handleKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('keydown', handleKey)
    return () => document.removeEventListener('keydown', handleKey)
  }, [open])

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', handleOutside)
    return () => document.removeEventListener('mousedown', handleOutside)
  }, [])

  async function markRead(id: string) {
    try {
      const res = await fetch(`/api/notifications/${id}`, { method: 'PATCH' })
      if (!res.ok) return
      setNotifications((p) => p.map((n) => (n.id === id ? { ...n, isRead: true } : n)))
      setServerUnread((prev) => (prev !== null ? Math.max(0, prev - 1) : prev))
    } catch {}
  }

  async function markAllRead() {
    try {
      const res = await fetch('/api/notifications', { method: 'PATCH' })
      if (!res.ok) return
      setNotifications((p) => p.map((n) => ({ ...n, isRead: true })))
      setServerUnread(0)
    } catch {}
  }

  async function deleteNotification(item: NotificationItem, e: React.MouseEvent) {
    e.stopPropagation()
    try {
      const res = await fetch(`/api/notifications/${item.id}`, { method: 'DELETE' })
      if (!res.ok) return
      setNotifications((p) => p.filter((n) => n.id !== item.id))
      if (!item.isRead) {
        setServerUnread((prev) => (prev !== null ? Math.max(0, prev - 1) : prev))
      }
    } catch {}
  }

  async function handleNotificationClick(n: NotificationItem) {
    if (!n.isRead) await markRead(n.id)
    const href = notificationActionPath(n.type, n.data, session?.user?.role)
    if (href) {
      setOpen(false)
      router.push(href)
    }
  }

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        aria-label={t('ui.bellAria')}
        onClick={() => setOpen((prev) => !prev)}
        className="relative shrink-0 p-2 rounded-lg text-slate-400 hover:text-accent hover:bg-primary/10 transition-all"
      >
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={1.5}
            d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9"
          />
        </svg>
        {unread > 0 && (
          <span className="absolute top-0.5 end-0.5 min-w-4 h-4 px-0.5 bg-red-500 rounded-full flex items-center justify-center text-white text-[10px] font-bold">
            {unread > 9 ? '9+' : unread}
          </span>
        )}
      </button>

      {open && (
        <div className="fixed inset-x-3 top-[4.25rem] sm:absolute sm:inset-x-auto sm:top-full sm:mt-2 sm:w-80 sm:end-0 bg-surface-elevated border border-white/10 rounded-2xl shadow-2xl overflow-hidden z-50">
          <div className="flex items-center justify-between px-4 py-3 border-b border-white/5">
            <h3 className="font-semibold text-white text-sm">{t('ui.title')}</h3>
            {unread > 0 && (
              <button
                type="button"
                onClick={() => void markAllRead()}
                className="text-xs text-accent hover:text-white transition-colors"
              >
                {t('ui.markAllRead')}
              </button>
            )}
          </div>

          <div className="max-h-96 overflow-y-auto">
            {notifications.length === 0 ? (
              <div className="text-center py-8 text-slate-500 text-sm">{t('ui.empty')}</div>
            ) : (
              notifications.slice(0, 20).map((n) => {
                const localized = localizeNotification(n, t, (k) => t.has(k))
                const href = notificationActionPath(n.type, n.data, session?.user?.role)
                return (
                  <div
                    key={n.id}
                    onClick={() => void handleNotificationClick(n)}
                    className={`px-4 py-3 border-b border-white/5 hover:bg-white/5 transition-all group
                      ${!n.isRead ? 'bg-primary/5' : ''} ${href ? 'cursor-pointer' : 'cursor-default opacity-90'}`}
                  >
                    <div className="flex items-start gap-3">
                      <span className="text-base flex-shrink-0">{getNotificationIcon(n.type)}</span>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium text-white">{localized.title}</p>
                        <p className="text-xs text-slate-400 mt-0.5 leading-relaxed line-clamp-2">
                          {localized.body}
                        </p>
                        <p className="text-xs text-slate-600 mt-1">
                          {new Date(n.createdAt).toLocaleString(dateLocale, {
                            dateStyle: 'short',
                            timeStyle: 'short',
                          })}
                        </p>
                      </div>
                      <div className="flex items-center gap-1 flex-shrink-0">
                        {!n.isRead && <div className="w-2 h-2 bg-accent rounded-full" />}
                        <button
                          type="button"
                          aria-label={t('ui.deleteAria')}
                          onClick={(e) => void deleteNotification(n, e)}
                          className="opacity-70 sm:opacity-0 sm:group-hover:opacity-100 text-slate-500 hover:text-red-400 transition-all text-xs px-1"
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

          <div className="border-t border-white/5 px-4 py-2.5 bg-black/10">
            <Link
              href="/notifications"
              onClick={() => setOpen(false)}
              className="block w-full text-center text-xs font-medium text-accent hover:text-white transition-colors"
            >
              {t('ui.viewAll')}
            </Link>
          </div>
        </div>
      )}
    </div>
  )
}
