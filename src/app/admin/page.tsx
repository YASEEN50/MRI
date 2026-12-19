'use client'

import { useCallback, useEffect, useState } from 'react'
import { useSession } from 'next-auth/react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import Navbar from '@/components/common/Navbar'
import { useAppLocale } from '@/hooks/useAppLocale'

interface AdminStats {
  totalUsers: number
  totalDoctors: number
  totalClients: number
  totalFacilities: number
  pendingDoctors: number
  pendingFacilities: number
  pendingPublications: number
  pendingAds: number
  pendingReports: number
  openTickets: number
  pendingWithdrawals: number
  pendingRefunds: number
  suspiciousDocs: number
  myOpenTasks: number
  totalAppointments: number
  completedAppointments: number
  totalReviews: number
  platformRevenue: number | null
}

interface QuickAction {
  key: string
  icon: string
  href: string
  perm?: string
  badge?: number
}

export default function AdminDashboard() {
  const { data: session, status } = useSession()
  const router = useRouter()
  const { locale, dir } = useAppLocale()
  const t = useTranslations('adminPanel.hub')

  const [stats, setStats] = useState<AdminStats | null>(null)
  const [permissions, setPermissions] = useState<string[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [statsError, setStatsError] = useState(false)

  const role = session?.user?.role
  const isOwner = role === 'OWNER'

  const loadDashboard = useCallback(async () => {
    setStatsError(false)
    try {
      const [sRes, pRes] = await Promise.all([
        fetch('/api/admin/stats', { cache: 'no-store' }).catch(() => null),
        fetch('/api/admin/permissions', { cache: 'no-store' }).catch(() => null),
      ])
      if (sRes && sRes.ok) {
        const sJson = await sRes.json().catch(() => null)
        if (sJson?.success && sJson.data) {
          setStats(sJson.data)
        } else {
          setStatsError(true)
        }
      } else {
        setStatsError(true)
      }
      if (pRes && pRes.ok) {
        const pJson = await pRes.json().catch(() => null)
        if (pJson?.success && Array.isArray(pJson.data?.permissions)) {
          setPermissions(pJson.data.permissions)
        }
      }
    } finally {
      setIsLoading(false)
    }
  }, [])

  useEffect(() => {
    if (status === 'unauthenticated') {
      router.push('/login')
      return
    }
    if (session && !['ADMIN', 'OWNER'].includes(session.user.role)) {
      router.push('/unauthorized')
      return
    }
    if (!session) return

    void loadDashboard()
  }, [session, status, router, loadDashboard])

  if (isLoading) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center">
        <div className="animate-spin w-8 h-8 border-2 border-emerald-500 border-t-transparent rounded-full" />
      </div>
    )
  }

  const can = (perm?: string) => {
    if (!perm) return true
    if (isOwner) return true
    return permissions.includes(perm)
  }

  const cards = [
    {
      title: t('card_pending_doctors'),
      value: stats?.pendingDoctors ?? 0,
      icon: '⏳',
      color: 'border-amber-500/30 bg-amber-500/10',
      textColor: 'text-amber-400',
      link: '/dashboard/admin/pending',
      urgent: (stats?.pendingDoctors ?? 0) > 0,
    },
    {
      title: t('card_pending_facilities'),
      value: stats?.pendingFacilities ?? 0,
      icon: '🏥',
      color: 'border-blue-500/30 bg-blue-500/10',
      textColor: 'text-blue-400',
      link: '/admin/facilities',
      urgent: (stats?.pendingFacilities ?? 0) > 0,
    },
    {
      title: t('card_my_tasks'),
      value: stats?.myOpenTasks ?? 0,
      icon: '📋',
      color: 'border-sky-500/30 bg-sky-500/10',
      textColor: 'text-sky-300',
      link: '/admin/tasks',
      urgent: (stats?.myOpenTasks ?? 0) > 0,
    },
    {
      title: t('card_open_tickets'),
      value: stats?.openTickets ?? 0,
      icon: '🎫',
      color: 'border-teal-500/30 bg-teal-500/10',
      textColor: 'text-teal-300',
      link: '/dashboard/support',
      urgent: (stats?.openTickets ?? 0) > 0,
    },
    {
      title: t('card_pending_publications'),
      value: stats?.pendingPublications ?? 0,
      icon: '📝',
      color: 'border-orange-500/30 bg-orange-500/10',
      textColor: 'text-orange-400',
      link: '/admin/publications',
      urgent: (stats?.pendingPublications ?? 0) > 0,
    },
    {
      title: t('card_pending_ads'),
      value: stats?.pendingAds ?? 0,
      icon: '📢',
      color: 'border-indigo-500/30 bg-indigo-500/10',
      textColor: 'text-indigo-300',
      link: '/admin/ads',
      urgent: (stats?.pendingAds ?? 0) > 0,
    },
    {
      title: t('card_pending_reports'),
      value: stats?.pendingReports ?? 0,
      icon: '🔎',
      color: 'border-rose-500/30 bg-rose-500/10',
      textColor: 'text-rose-400',
      link: '/admin/moderation',
      urgent: (stats?.pendingReports ?? 0) > 0,
    },
    {
      title: t('card_pending_withdrawals'),
      value: stats?.pendingWithdrawals ?? 0,
      icon: '💸',
      color: 'border-emerald-500/30 bg-emerald-500/10',
      textColor: 'text-emerald-400',
      link: '/admin/withdrawals',
      urgent: (stats?.pendingWithdrawals ?? 0) > 0,
    },
  ]

  const allActions: QuickAction[] = [
    { key: 'my_tasks', icon: '📋', href: '/admin/tasks', badge: stats?.myOpenTasks },
    { key: 'pending_queue', icon: '⏳', href: '/dashboard/admin/pending', perm: 'canViewVerification', badge: (stats?.pendingDoctors ?? 0) + (stats?.pendingFacilities ?? 0) },
    { key: 'verification_v2', icon: '🔐', href: '/admin/verification-v2', perm: 'canViewVerification' },
    { key: 'doctors_dir', icon: '👨‍⚕️', href: '/admin/doctors', perm: 'canViewVerification' },
    { key: 'facilities_dir', icon: '🏥', href: '/admin/facilities', perm: 'canViewVerification' },
    { key: 'publications', icon: '📝', href: '/admin/publications', perm: 'canModerateContent', badge: stats?.pendingPublications },
    { key: 'paid_ads', icon: '📢', href: '/admin/ads', perm: 'canModerateContent', badge: stats?.pendingAds },
    { key: 'moderation', icon: '🔎', href: '/admin/moderation', perm: 'canModerateContent', badge: stats?.pendingReports },
    { key: 'support_tickets', icon: '🎫', href: '/dashboard/support', perm: 'canManageSupport', badge: stats?.openTickets },
    { key: 'withdrawals', icon: '💸', href: '/admin/withdrawals', perm: 'canManageWithdrawals', badge: stats?.pendingWithdrawals },
    { key: 'patient_refunds', icon: '↩️', href: '/admin/patient-refunds', perm: 'canManageWithdrawals', badge: stats?.pendingRefunds },
    { key: 'verification_stats', icon: '📊', href: '/admin/verification-stats', perm: 'canViewVerification' },
    { key: 'fraud_events', icon: '🚨', href: '/admin/fraud-events', perm: 'canViewVerification' },
    { key: 'suspicious_docs', icon: '🔬', href: '/admin/suspicious-documents', perm: 'canViewVerification', badge: stats?.suspiciousDocs },
    { key: 'intelligence', icon: '🔭', href: '/admin/intelligence', perm: 'canViewVerification' },
    { key: 'platform_stats', icon: '📈', href: '/admin/stats', perm: 'canViewAnalytics' },
  ]

  const actions = allActions.filter((a) => can(a.perm))

  return (
    <div className="min-h-screen bg-slate-950" dir={dir}>
      <Navbar locale={locale} />
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-10 space-y-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-3xl font-bold text-white">{t('title')}</h1>
            <p className="text-slate-400 mt-1 text-sm">
              {t('welcome', {
                name: session?.user?.piUsername
                  ? `@${session.user.piUsername}`
                  : session?.user?.email ?? '',
              })}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="px-3 py-1.5 rounded-xl text-xs font-medium bg-emerald-500/15 border border-emerald-500/30 text-emerald-300">
              {isOwner
                ? t('owner_full_access')
                : t('granted_perms_count', { count: permissions.length })}
            </span>
            {isOwner && (
              <Link
                href="/owner"
                className="px-3.5 py-1.5 rounded-xl text-xs font-medium bg-amber-500/15 border border-amber-500/30 text-amber-300 hover:bg-amber-500/25"
              >
                👑 {t('back_to_owner')}
              </Link>
            )}
          </div>
        </div>

        {statsError && (
          <div className="px-4 py-3 rounded-2xl bg-red-500/10 border border-red-500/30 flex flex-wrap items-center justify-between gap-3">
            <p className="text-red-300 text-sm">{t('stats_error')}</p>
            <button
              type="button"
              onClick={() => void loadDashboard()}
              className="px-3 py-1.5 rounded-lg text-xs font-medium bg-red-500/20 hover:bg-red-500/30 text-red-200 transition-colors"
            >
              {t('retry')}
            </button>
          </div>
        )}

        {(stats?.myOpenTasks ?? 0) > 0 && (
          <Link
            href="/admin/tasks"
            className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-2xl bg-sky-500/10 border border-sky-500/30 hover:bg-sky-500/15 transition-all"
          >
            <div className="flex items-center gap-3">
              <span className="text-2xl">📋</span>
              <div>
                <p className="text-white font-semibold text-sm">
                  {t('tasks_banner_title', { count: stats?.myOpenTasks ?? 0 })}
                </p>
                <p className="text-sky-200/80 text-xs">{t('tasks_banner_desc')}</p>
              </div>
            </div>
            <span className="px-3 py-1.5 rounded-xl bg-sky-500/20 text-sky-200 text-xs font-medium">
              {t('open_tasks_btn')} →
            </span>
          </Link>
        )}

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          {cards.map((card) => (
            <Link
              key={card.title}
              href={card.link}
              className={`relative p-5 rounded-2xl border ${card.color} hover:scale-[1.02] transition-all`}
            >
              {card.urgent && (
                <span className="absolute top-2.5 left-2.5 w-2.5 h-2.5 bg-red-500 rounded-full animate-pulse" />
              )}
              <div className="text-2xl mb-2">{card.icon}</div>
              <p className={`text-2xl font-bold ${card.textColor}`}>{card.value}</p>
              <p className="text-slate-300 text-xs mt-1">{card.title}</p>
            </Link>
          ))}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <Link
            href="/admin/doctors"
            className="p-3.5 rounded-xl bg-white/[0.03] border border-white/[0.08] hover:bg-white/[0.06] flex items-center justify-between"
          >
            <span className="text-slate-400">{t('stat_total_doctors')}</span>
            <strong className="text-emerald-400 text-sm">{stats?.totalDoctors ?? 0}</strong>
          </Link>
          <Link
            href="/admin/facilities"
            className="p-3.5 rounded-xl bg-white/[0.03] border border-white/[0.08] hover:bg-white/[0.06] flex items-center justify-between"
          >
            <span className="text-slate-400">{t('stat_total_facilities')}</span>
            <strong className="text-blue-400 text-sm">{stats?.totalFacilities ?? 0}</strong>
          </Link>
          <Link
            href="/admin/stats"
            className="p-3.5 rounded-xl bg-white/[0.03] border border-white/[0.08] hover:bg-white/[0.06] flex items-center justify-between"
          >
            <span className="text-slate-400">{t('stat_total_users')}</span>
            <strong className="text-white text-sm">{stats?.totalUsers ?? 0}</strong>
          </Link>
          <Link
            href="/admin/stats"
            className="p-3.5 rounded-xl bg-white/[0.03] border border-white/[0.08] hover:bg-white/[0.06] flex items-center justify-between"
          >
            <span className="text-slate-400">{t('stat_total_appointments')}</span>
            <strong className="text-purple-400 text-sm">{stats?.totalAppointments ?? 0}</strong>
          </Link>
        </div>

        <div className="bg-white/[0.03] border border-white/[0.08] rounded-2xl p-6">
          <h2 className="text-lg font-bold text-white mb-4">{t('quick_actions')}</h2>
          {actions.length === 0 ? (
            <p className="text-slate-400 text-sm">{t('no_permissions_hint')}</p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {actions.map((action) => (
                <Link
                  key={action.key}
                  href={action.href}
                  className="flex items-center justify-between gap-3 p-4 bg-white/5 hover:bg-white/10 border border-white/10 rounded-xl transition-all"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="text-2xl shrink-0">{action.icon}</span>
                    <span className="text-sm text-slate-200 truncate">
                      {t(`action_${action.key}`)}
                    </span>
                  </div>
                  {(action.badge ?? 0) > 0 && (
                    <span className="px-2 py-0.5 rounded-full text-xs font-bold bg-amber-500/20 text-amber-300 border border-amber-500/30 shrink-0">
                      {action.badge}
                    </span>
                  )}
                </Link>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
