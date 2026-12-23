'use client'
// src/components/common/Navbar.tsx

import { Suspense, useState } from 'react'
import Link from 'next/link'
import { useSession } from 'next-auth/react'
import { useTranslations } from 'next-intl'
import { useRouter } from 'next/navigation'
import { Role } from '@prisma/client'
import SearchBar from '@/components/common/SearchBar'
import NotificationBell from '@/components/NotificationBell'
import PageBackNav from '@/components/common/PageBackNav'
import { performLogout } from '@/lib/auth-logout'
import { cn } from '@/lib/cn'
import { useAppLocale } from '@/hooks/useAppLocale'
import { useSwitchLocale } from '@/components/i18n/ClientLocaleProvider'
import { LOCALE_OPTIONS, getLocaleMeta } from '@/i18n/locales'

interface NavbarProps {
  locale?: string
}

function getDashboardLink(role?: Role) {
  switch (role) {
    case Role.OWNER:    return '/owner'
    case Role.ADMIN:    return '/admin'
    case Role.DOCTOR:   return '/dashboard/doctor'
    case Role.FACILITY: return '/dashboard/facility/overview'
    case Role.CLIENT:   return '/dashboard/client/appointments'
    default:            return '/dashboard'
  }
}

function getRoleNavLinks(
  role: Role | undefined,
  t: (k: string) => string,
  approvalStatus?: string | null,
) {
  if (!role || role === Role.CLIENT) {
    return [
      { href: '/',             label: t('nav.home') },
      { href: '/publications', label: t('nav.publications') },
      { href: '/doctors',      label: t('nav.doctors') },
      { href: '/facilities',   label: t('nav.facilities') },
      { href: '/consult-now', label: t('nav.instant_consult') },
      { href: '/appointments', label: t('nav.my_appointments') },
      { href: '/dashboard/support', label: t('nav.support') },
    ]
  }
  if (role === Role.DOCTOR) {
    if (approvalStatus && approvalStatus !== 'APPROVED') {
      return [
        { href: '/',                              label: t('nav.home') },
        { href: '/doctor/pending',                label: t('dashboard.nav.verification') },
        { href: '/dashboard/client/appointments', label: t('nav.my_care') },
        { href: '/consult-now',                   label: t('nav.instant_consult') },
        { href: '/doctors',                       label: t('nav.doctors') },
        { href: '/facilities',                    label: t('nav.facilities') },
        { href: '/dashboard/support',             label: t('nav.support') },
      ]
    }
    return [
      { href: '/',                                 label: t('nav.home') },
      { href: '/dashboard/doctor',                 label: t('nav.dashboard') },
      { href: '/dashboard/doctor/schedule',        label: t('nav.schedule') },
      { href: '/dashboard/doctor/instant-consult', label: t('nav.instant') },
      { href: '/dashboard/doctor/chat',            label: t('nav.chat') },
      { href: '/dashboard/doctor/labs',            label: t('nav.labs') },
      { href: '/dashboard/client/appointments',    label: t('nav.my_care') },
      { href: '/consult-now',                      label: t('nav.instant_consult') },
      { href: '/dashboard/doctor/settings',        label: t('nav.settings') },
      { href: '/doctors',                          label: t('nav.doctors') },
    ]
  }
  if (role === Role.FACILITY) {
    return [
      { href: '/',                              label: t('nav.home') },
      { href: '/dashboard/facility/overview', label: t('nav.facility_overview') },
      { href: '/dashboard/facility/availability', label: t('nav.availability') },
      { href: '/dashboard/facility/departments', label: t('nav.departments') },
      { href: '/dashboard/facility/department-doctors', label: t('nav.dept_doctors') },
      { href: '/dashboard/facility/on-call',      label: t('nav.on_call') },
      { href: '/dashboard/facility/appointments', label: t('nav.my_appointments') },
      { href: '/dashboard/facility/labs',         label: t('nav.labs') },
      { href: '/dashboard/facility/referrals',    label: t('nav.referrals') },
      { href: '/dashboard/facility/reviews', label: t('nav.reviews') },
      { href: '/dashboard/client/appointments', label: t('nav.my_care') },
      { href: '/dashboard/facility/settings',   label: t('nav.settings') },
      { href: '/dashboard/facility/doctors',  label: t('nav.doctors') },
      { href: '/dashboard/support',           label: t('nav.support') },
      { href: '/facilities',                  label: t('nav.facilities') },
    ]
  }
  if (role === Role.ADMIN || role === Role.OWNER) {
    return [
      { href: '/',                              label: t('nav.home') },
      { href: getDashboardLink(role),          label: role === Role.OWNER ? t('nav.owner_panel') : t('nav.dashboard') },
      ...(role === Role.OWNER ? [{ href: '/owner/users', label: t('nav.owner_users') }] : []),
      ...(role === Role.ADMIN ? [{ href: '/admin/tasks', label: t('nav.admin_tasks') }] : []),
      { href: role === Role.OWNER ? '/owner/ads' : '/admin/ads', label: t('nav.admin_ads') },
      { href: '/dashboard/admin/pending',      label: t('nav.pending') },
      { href: '/admin/verification-v2',        label: t('nav.verification_v2') },
      { href: '/admin/moderation',             label: t('nav.moderation') },
      { href: '/dashboard/support',            label: t('nav.support') },
      { href: '/dashboard/client/appointments', label: t('nav.my_care') },
    ]
  }
  return [
    { href: '/',           label: t('nav.home') },
    { href: '/doctors',    label: t('nav.doctors') },
    { href: '/facilities', label: t('nav.facilities') },
  ]
}

export default function Navbar(_props: NavbarProps) {
  const { locale, isRTL } = useAppLocale()
  const { changeLocale, switching: switchingLocale } = useSwitchLocale()
  const { data: session, status, update } = useSession()
  const [exitingPreview, setExitingPreview] = useState(false)
  const t = useTranslations()
  const ts = useTranslations('shellExtra')
  const router = useRouter()
  const [menuOpen, setMenuOpen] = useState(false)
  const [userMenuOpen, setUserMenuOpen] = useState(false)
  const [langMenuOpen, setLangMenuOpen] = useState(false)
  const activeLocaleMeta = getLocaleMeta(locale)
  const role = session?.user?.role as Role | undefined
  const [loggingOut, setLoggingOut] = useState(false)
  const isLoggedIn = status === 'authenticated' && !!session
  const isOwnerPreview = Boolean(session?.user?.isOwnerPreview)
  const navLinks = getRoleNavLinks(role, t, session?.user?.approvalStatus)

  async function handleExitPreview() {
    if (exitingPreview) return
    setExitingPreview(true)
    try {
      const res = await fetch('/api/owner/preview-role', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: 'OWNER' }),
      })
      if (res.ok) {
        await update({ previewRole: 'OWNER' })
        router.push('/owner')
      }
    } finally {
      setExitingPreview(false)
    }
  }

  function handleLogout() {
    if (loggingOut) return
    setLoggingOut(true)
    setUserMenuOpen(false)
    void performLogout('/pi.html?logged_out=1').catch(() => setLoggingOut(false))
  }

  async function handleSelectLocale(code: (typeof LOCALE_OPTIONS)[number]['code']) {
    setLangMenuOpen(false)
    setMenuOpen(false)
    await changeLocale(code)
  }

  return (
    <nav className="sticky top-0 z-50 bg-background/85 backdrop-blur-xl border-b border-white/[0.06]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-16">

          <Link href="/" className="flex items-center gap-2.5 flex-shrink-0 group">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-primary to-accent flex items-center justify-center shadow-glow-primary group-hover:shadow-glow transition-shadow">
              <svg className="w-4 h-4 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                  d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" />
              </svg>
            </div>
            <div className="hidden sm:block">
              <span className="font-bold text-white text-base leading-tight block tracking-wide">MRI</span>
              <span className="text-[10px] text-slate-400 leading-none">
                {ts('trustedPlatform')}
              </span>
            </div>
          </Link>

          <div className="hidden md:flex items-center gap-0.5">
            {navLinks.map(link => (
              <Link key={link.href} href={link.href}
                className="px-3 py-2 rounded-lg text-sm text-slate-400 hover:text-white hover:bg-primary/10 transition-all">
                {link.label}
              </Link>
            ))}
          </div>

          <div className="flex items-center gap-1.5">
            <div className="hidden md:block"><SearchBar /></div>
            {isOwnerPreview && (
              <button
                type="button"
                onClick={() => void handleExitPreview()}
                disabled={exitingPreview}
                className="px-2.5 py-1.5 rounded-lg bg-purple-500/20 hover:bg-purple-500/30 border border-purple-400/35 text-xs font-semibold text-purple-200 transition-all disabled:opacity-50"
              >
                {exitingPreview
                  ? ts('exitingOwner')
                  : ts('ownerBtn')}
              </button>
            )}
            {isLoggedIn && (
              <div className="hidden md:block">
                <NotificationBell />
              </div>
            )}

            <div className="relative">
              <button
                type="button"
                onClick={() => setLangMenuOpen(v => !v)}
                disabled={switchingLocale}
                aria-label="Language"
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-primary/10 border border-white/10 text-xs text-slate-300 hover:text-white transition-all disabled:opacity-50"
              >
                <span>{activeLocaleMeta.flag}</span>
                <span className="hidden sm:inline">{activeLocaleMeta.nativeLabel}</span>
                <span className="sm:hidden uppercase">{activeLocaleMeta.code}</span>
                <span className="text-[10px] text-slate-500">▾</span>
              </button>
              {langMenuOpen && (
                <div
                  className={cn(
                    'absolute top-full mt-2 w-44 bg-surface-elevated border border-white/10 rounded-xl shadow-2xl overflow-hidden z-50',
                    isRTL ? 'left-0' : 'right-0',
                  )}
                >
                  {LOCALE_OPTIONS.map(opt => (
                    <button
                      key={opt.code}
                      type="button"
                      onClick={() => void handleSelectLocale(opt.code)}
                      className={cn(
                        'w-full flex items-center justify-between px-3 py-2 text-xs transition-all',
                        opt.code === locale
                          ? 'bg-primary/20 text-white font-semibold'
                          : 'text-slate-300 hover:bg-white/5 hover:text-white',
                      )}
                    >
                      <span className="flex items-center gap-2">
                        <span>{opt.flag}</span>
                        <span>{opt.nativeLabel}</span>
                      </span>
                      {opt.code === locale && <span className="text-emerald-400">✓</span>}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {isLoggedIn ? (
              <div className="relative">
                <button onClick={() => setUserMenuOpen(!userMenuOpen)}
                  className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-primary/10 border border-white/10 transition-all">
                  <div className="w-7 h-7 rounded-full bg-gradient-to-br from-primary to-accent flex items-center justify-center text-xs font-bold text-white">
                    {session.user.email?.[0]?.toUpperCase() ?? session.user.piUsername?.[0]?.toUpperCase() ?? 'U'}
                  </div>
                  <svg className={cn('w-3 h-3 text-slate-500 transition-transform hidden lg:block', userMenuOpen && 'rotate-180')}
                    fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                  </svg>
                </button>

                {userMenuOpen && (
                  <div className={cn(
                    'absolute top-full mt-2 w-52 bg-surface-elevated border border-white/10 rounded-xl shadow-2xl overflow-hidden z-50',
                    isRTL ? 'left-0' : 'right-0',
                  )}>
                    <div className="px-3 py-2.5 border-b border-white/5">
                      <p className="text-xs text-slate-500">{t('nav.dashboard')}</p>
                      <p className="text-xs font-medium text-accent mt-0.5 capitalize">{session.user.role.toLowerCase()}</p>
                    </div>
                    <Link href={getDashboardLink(role)} onClick={() => setUserMenuOpen(false)}
                      className="flex items-center gap-2 px-3 py-2.5 text-sm text-slate-300 hover:bg-primary/10 hover:text-white transition-all">
                      🏠 {t('nav.dashboard')}
                    </Link>
                    {(role === Role.DOCTOR || role === Role.FACILITY) && (
                      <Link href="/dashboard/client/appointments" onClick={() => setUserMenuOpen(false)}
                        className="flex items-center gap-2 px-3 py-2.5 text-sm text-emerald-300 hover:bg-primary/10 hover:text-white transition-all">
                        🩺 {t('nav.my_care')}
                      </Link>
                    )}
                    {(role === Role.DOCTOR || role === Role.FACILITY) && (
                      <Link
                        href={role === Role.FACILITY ? '/dashboard/facility/settings' : '/dashboard/doctor/settings'}
                        onClick={() => setUserMenuOpen(false)}
                        className="flex items-center gap-2 px-3 py-2.5 text-sm text-slate-300 hover:bg-primary/10 hover:text-white transition-all"
                      >
                        ⚙️ {t('nav.settings')}
                      </Link>
                    )}
                    <Link href="/profile" onClick={() => setUserMenuOpen(false)}
                      className="flex items-center gap-2 px-3 py-2.5 text-sm text-slate-300 hover:bg-primary/10 hover:text-white transition-all">
                      👤 {ts('profileMenu')}
                    </Link>
                    <button type="button" onClick={() => void handleLogout()} disabled={loggingOut}
                      className="w-full flex items-center gap-2 px-3 py-2.5 text-sm text-red-400 hover:bg-danger/10 transition-all disabled:opacity-50">
                      🚪 {loggingOut ? ts('signingOut') : t('nav.logout')}
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="flex items-center gap-1.5">
                <Link href="/login?site=full" className="px-3 py-1.5 text-sm text-slate-400 hover:text-white transition-colors hidden sm:block">
                  {t('nav.login')}
                </Link>
                <Link href="/register?site=full"
                  className="px-3 py-1.5 text-sm bg-primary hover:bg-primary-400 text-white rounded-lg font-medium transition-all shadow-glow-primary">
                  {t('nav.register')}
                </Link>
              </div>
            )}

            <button onClick={() => setMenuOpen(!menuOpen)}
              className="md:hidden p-2 rounded-lg text-slate-400 hover:text-white hover:bg-white/5">
              <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                {menuOpen
                  ? <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                  : <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />}
              </svg>
            </button>
          </div>
        </div>

        {menuOpen && (
          <div className="md:hidden border-t border-white/5 py-3 space-y-1 animate-fade-in">
            {navLinks.map(link => (
              <Link key={link.href} href={link.href} onClick={() => setMenuOpen(false)}
                className="block px-3 py-2.5 rounded-lg text-sm text-slate-400 hover:text-white hover:bg-primary/10">
                {link.label}
              </Link>
            ))}
            <div className="px-3 pt-2"><SearchBar variant="hero" /></div>
          </div>
        )}
      </div>
      <Suspense fallback={null}>
        <PageBackNav locale={locale} />
      </Suspense>
    </nav>
  )
}
