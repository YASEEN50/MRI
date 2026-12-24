'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useSession } from 'next-auth/react'
import { useTranslations } from 'next-intl'
import {
  activeMobileNavKey,
  buildMobileNavItems,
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
    case 'file':
      return (
        <svg {...props}>
          <path d="M14 3H7a2 2 0 00-2 2v14a2 2 0 002 2h10a2 2 0 002-2V8z" />
          <path d="M14 3v5h5" />
          <path d="M9 13h6M9 17h6" />
        </svg>
      )
    case 'user':
      return (
        <svg {...props}>
          <circle cx="12" cy="8" r="4" />
          <path d="M4 21v-1a7 7 0 0114 0v1" />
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
  }
}

export default function MobileBottomNav() {
  const { data: session, status } = useSession()
  const pathname = usePathname()
  const t = useTranslations('mobileNav')

  if (status !== 'authenticated' || shouldHideMobileBottomNav(pathname)) {
    return null
  }

  const items = buildMobileNavItems(session?.user?.role)
  const activeKey = activeMobileNavKey(pathname, items)
  // Patient light phase 1: home + doctor/facility pages are light,
  // dashboards stay dark, so the bar follows the page it sits on.
  const isPatientLight =
    pathname === '/' ||
    pathname.startsWith('/doctors/') ||
    pathname.startsWith('/facilities/')

  return (
    <>
      <div className="h-[calc(4.75rem+env(safe-area-inset-bottom))] md:hidden" aria-hidden />
      <nav
        aria-label={t('ariaLabel')}
        className={`fixed bottom-0 inset-x-0 z-40 md:hidden border-t pb-[env(safe-area-inset-bottom)] ${
          isPatientLight
            ? 'border-[#C4D5C8] bg-[#F3F7F2]'
            : 'border-white/10 bg-background-deep'
        }`}
      >
        <div className="grid grid-cols-4 h-16 px-1">
          {items.map((item) => {
            const active = item.key === activeKey
            const label = t(item.labelKey)
            // Doctor instant-consult: native anchor = full document load,
            // bypassing the stale client router cache that rendered a
            // spurious 404 in long-lived Pi Browser sessions after
            // frequent deployments (2026-12-23).
            const isInstant = item.key === 'instant'
            const Wrapper = isInstant ? 'a' : Link
            return (
              <Wrapper
                key={item.key}
                href={item.href}
                {...(isInstant ? {} : { prefetch: false })}
                aria-current={active ? 'page' : undefined}
                className={`relative flex flex-col items-center justify-center h-full gap-1 transition-colors ${
                  active
                    ? isPatientLight
                      ? 'text-[#0B6E6E]'
                      : 'text-accent'
                    : isPatientLight
                      ? 'text-[#4E6E67] hover:text-[#0B4F4A]'
                      : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {active && (
                  <span
                    className={`absolute top-0 w-8 h-0.5 rounded-full ${
                      isPatientLight ? 'bg-[#0B6E6E]' : 'bg-accent'
                    }`}
                    aria-hidden
                  />
                )}
                <NavIcon name={item.icon} active={active} />
                <span
                  className={`text-[11px] leading-none truncate max-w-[5.5rem] ${
                    active ? 'font-semibold' : 'font-medium'
                  }`}
                >
                  {label}
                </span>
              </Wrapper>
            )
          })}
        </div>
      </nav>
    </>
  )
}
