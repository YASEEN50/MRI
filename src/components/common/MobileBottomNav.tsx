'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useSession } from 'next-auth/react'
import { useTranslations } from 'next-intl'
import {
  buildMobileNavItems,
  isMobileNavItemActive,
  shouldHideMobileBottomNav,
  type MobileNavIcon,
} from '@/lib/navigation/mobile-nav'

function NavIcon({ name, active }: { name: MobileNavIcon; active: boolean }) {
  const sw = active ? 2.2 : 1.75
  const props = {
    className: 'w-5 h-5',
    fill: 'none',
    viewBox: '0 0 24 24',
    stroke: 'currentColor',
    strokeWidth: sw,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true,
  }
  switch (name) {
    case 'home':
      return (
        <svg {...props}>
          <path d="M3 10.5L12 3l9 7.5" />
          <path d="M5 9.5V20a1 1 0 001 1h4v-6h4v6h4a1 1 0 001-1V9.5" />
        </svg>
      )
    case 'doctors':
      return (
        <svg {...props}>
          <path d="M6 4v5a4 4 0 008 0V4" />
          <path d="M10 13v2a5 5 0 0010 0v-2" />
          <circle cx="20" cy="11" r="2" />
          <path d="M4 4h4M12 4h4" />
        </svg>
      )
    case 'consult':
      return (
        <svg {...props}>
          <path d="M13 2L4 14h7l-1 8 9-12h-7l1-8z" />
        </svg>
      )
    case 'calendar':
      return (
        <svg {...props}>
          <rect x="3" y="5" width="18" height="16" rx="2" />
          <path d="M16 3v4M8 3v4M3 10h18" />
        </svg>
      )
    case 'chat':
      return (
        <svg {...props}>
          <path d="M21 15a2 2 0 01-2 2H8l-5 4V5a2 2 0 012-2h14a2 2 0 012 2z" />
        </svg>
      )
    case 'grid':
      return (
        <svg {...props}>
          <rect x="3" y="3" width="7" height="7" rx="1.5" />
          <rect x="14" y="3" width="7" height="7" rx="1.5" />
          <rect x="3" y="14" width="7" height="7" rx="1.5" />
          <rect x="14" y="14" width="7" height="7" rx="1.5" />
        </svg>
      )
    case 'queue':
      return (
        <svg {...props}>
          <path d="M9 6h11M9 12h11M9 18h11" />
          <path d="M4 6h.01M4 12h.01M4 18h.01" />
        </svg>
      )
    case 'tasks':
      return (
        <svg {...props}>
          <rect x="4" y="4" width="16" height="16" rx="2" />
          <path d="M8.5 12l2.5 2.5 4.5-5" />
        </svg>
      )
    case 'users':
      return (
        <svg {...props}>
          <path d="M16 21v-2a4 4 0 00-4-4H6a4 4 0 00-4 4v2" />
          <circle cx="9" cy="7" r="4" />
          <path d="M22 21v-2a4 4 0 00-3-3.87M16 3.13a4 4 0 010 7.75" />
        </svg>
      )
    case 'wallet':
      return (
        <svg {...props}>
          <path d="M3 7a2 2 0 012-2h14a2 2 0 012 2v10a2 2 0 01-2 2H5a2 2 0 01-2-2V7z" />
          <path d="M16 12h5" />
          <circle cx="16.5" cy="12" r="0.75" fill="currentColor" />
        </svg>
      )
    case 'bell':
      return (
        <svg {...props}>
          <path d="M18 8a6 6 0 10-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
          <path d="M13.73 21a2 2 0 01-3.46 0" />
        </svg>
      )
  }
}

export default function MobileBottomNav() {
  const { data: session, status } = useSession()
  const pathname = usePathname()
  const t = useTranslations('mobileNav')
  const [unreadCount, setUnreadCount] = useState(0)

  const hidden = status !== 'authenticated' || shouldHideMobileBottomNav(pathname)

  const loadUnread = useCallback(async () => {
    try {
      const res = await fetch('/api/notifications?limit=1', { cache: 'no-store' })
      if (!res.ok) return
      const json = await res.json()
      if (typeof json.meta?.unreadCount === 'number') {
        setUnreadCount(json.meta.unreadCount)
      }
    } catch {}
  }, [])

  useEffect(() => {
    if (status !== 'authenticated') return
    void loadUnread()
    const onUpdated = () => void loadUnread()
    window.addEventListener('mri:notifications-updated', onUpdated)
    return () => window.removeEventListener('mri:notifications-updated', onUpdated)
  }, [status, loadUnread])

  if (hidden) return null

  const items = buildMobileNavItems(session?.user?.role)

  return (
    <>
      <div className="h-[calc(4.75rem+env(safe-area-inset-bottom))] md:hidden" aria-hidden />
      <nav
        aria-label={t('ariaLabel')}
        className="fixed bottom-0 inset-x-0 z-40 md:hidden border-t border-white/10 bg-background-deep/95 backdrop-blur-xl pb-[env(safe-area-inset-bottom)]"
      >
        <div className="grid grid-cols-5 items-end h-16 px-1">
          {items.map((item) => {
            const active = isMobileNavItemActive(pathname, item.href)
            const label = t(item.labelKey)
            if (item.highlight) {
              // Instant-consult button: native anchor = full document
              // load, bypassing the stale client router cache that
              // rendered a spurious 404 in long-lived Pi Browser
              // sessions after frequent deployments (2026-12-23).
              const isInstant = item.key === 'instant' || item.key === 'consult'
              const Wrapper = isInstant ? 'a' : Link
              return (
                <Wrapper
                  key={item.key}
                  href={item.href}
                  {...(isInstant ? {} : { prefetch: false })}
                  aria-current={active ? 'page' : undefined}
                  className="flex flex-col items-center justify-end pb-1.5 -mt-5 group"
                >
                  <span
                    className={`w-12 h-12 rounded-2xl flex items-center justify-center shadow-lg border transition-transform active:scale-95 ${
                      active
                        ? 'bg-accent text-background-deep border-accent shadow-accent/30'
                        : 'bg-primary text-white border-white/20 shadow-primary/30 group-hover:bg-primary-400'
                    }`}
                  >
                    <NavIcon name={item.icon} active />
                  </span>
                  <span
                    className={`text-[10px] font-semibold mt-1 truncate max-w-full ${
                      active ? 'text-accent' : 'text-slate-300'
                    }`}
                  >
                    {label}
                  </span>
                </Wrapper>
              )
            }
            return (
              <Link
                key={item.key}
                href={item.href}
                prefetch={false}
                aria-current={active ? 'page' : undefined}
                className={`relative flex flex-col items-center justify-center h-full gap-1 transition-colors ${
                  active ? 'text-accent' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {active && (
                  <span className="absolute top-0 w-6 h-0.5 rounded-full bg-accent" aria-hidden />
                )}
                <span className="relative">
                  <NavIcon name={item.icon} active={active} />
                  {item.badge === 'notifications' && unreadCount > 0 && (
                    <span className="absolute -top-1.5 -end-2 min-w-[16px] h-4 px-1 rounded-full bg-red-500 text-white text-[10px] font-bold flex items-center justify-center leading-none">
                      {unreadCount > 9 ? '9+' : unreadCount}
                    </span>
                  )}
                </span>
                <span className="text-[10px] font-medium leading-none truncate max-w-[4.5rem]">
                  {label}
                </span>
              </Link>
            )
          })}
        </div>
      </nav>
    </>
  )
}
