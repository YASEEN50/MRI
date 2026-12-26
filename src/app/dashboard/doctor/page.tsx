'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useSession } from 'next-auth/react'
import { useTranslations } from 'next-intl'
import { Role } from '@prisma/client'
import DashboardShell from '@/components/dashboard/DashboardShell'
import { useRequireAuth } from '@/hooks/useRequireAuth'
import { useAppLocale } from '@/hooks/useAppLocale'
import { DashboardIcon, type DashboardIconName } from '@/components/dashboard/DashboardIcon'
import CopyPublicLink from '@/components/profile/CopyPublicLink'
import FollowerInsights from '@/components/follows/FollowerInsights'
import {
  canManagePrescription,
  prescriptionHref,
  scheduleAppointmentHref,
} from '@/lib/navigation/prescription-paths'

interface HubAnalytics {
  overview?: {
    totalAppointments?: number
    completedTotal?: number
    pendingCount?: number
  }
  reviews?: {
    total?: number
    average?: number
  }
  earnings?: {
    piBalance?: number
    piPendingBalance?: number
  }
}

interface HubSettings {
  id?: string
  firstName?: string
  lastName?: string
  specialization?: string
  city?: string | null
  country?: string
  consultationFee?: number | null
  approvalStatus?: string
}

interface HubAppointment {
  id: string
  status: string
  type: string
  scheduledAt: string
  clientName?: string
  reason?: string
  canJoinVideo?: boolean
  videoJoinPath?: string | null
}

type HubSectionItem = { key: string; href: string; icon: DashboardIconName; color: string }
type HubGroup = { id: 'clinical' | 'practice' | 'finance' | 'account'; items: ReadonlyArray<HubSectionItem> }

const HUB_GROUPS: ReadonlyArray<HubGroup> = [
  {
    id: 'clinical',
    items: [
      { key: 'instantConsult', href: '/dashboard/doctor/instant-consult', icon: 'bolt', color: '#f59e0b' },
      { key: 'chat', href: '/dashboard/doctor/chat', icon: 'message', color: '#38bdf8' },
      { key: 'labs', href: '/dashboard/doctor/labs', icon: 'flask', color: '#06b6d4' },
      { key: 'referrals', href: '/dashboard/doctor/referrals', icon: 'handshake', color: '#f472b6' },
    ],
  },
  {
    id: 'practice',
    items: [
      { key: 'availability', href: '/dashboard/doctor/availability', icon: 'clock', color: '#60a5fa' },
      { key: 'settings', href: '/dashboard/doctor/settings', icon: 'hospital', color: '#2dd4bf' },
      { key: 'publications', href: '/dashboard/doctor/publications', icon: 'edit', color: '#fb923c' },
    ],
  },
  {
    id: 'finance',
    items: [
      { key: 'withdrawals', href: '/dashboard/doctor/withdrawals', icon: 'banknote', color: '#34d399' },
      { key: 'transactions', href: '/dashboard/doctor/transactions', icon: 'scroll', color: '#fbbf24' },
      { key: 'paymentSettings', href: '/dashboard/doctor/payment-settings', icon: 'card', color: '#a78bfa' },
      { key: 'analytics', href: '/dashboard/doctor/analytics', icon: 'chart', color: '#818cf8' },
      { key: 'premio', href: '/dashboard/doctor/premio', icon: 'gem', color: '#c084fc' },
    ],
  },
  {
    id: 'account',
    items: [
      { key: 'personalCare', href: '/dashboard/client/appointments', icon: 'stethoscope', color: '#22d3ee' },
      { key: 'support', href: '/dashboard/support', icon: 'message', color: '#38bdf8' },
    ],
  },
]

export default function UnifiedDoctorDashboard() {
  const { isLoading, isAuthenticated } = useRequireAuth({ roles: [Role.DOCTOR] })
  const { data: session, update } = useSession()
  const { dir, dateLocale } = useAppLocale()
  const t = useTranslations('doctorHub')
  const arrow = dir === 'rtl' ? '←' : '→'
  const router = useRouter()

  const [analytics, setAnalytics] = useState<HubAnalytics | null>(null)
  const [settings, setSettings] = useState<HubSettings | null>(null)
  const [appointments, setAppointments] = useState<HubAppointment[]>([])
  const [sampleLoading, setSampleLoading] = useState(false)
  const [exitingPreview, setExitingPreview] = useState(false)
  const [sampleResult, setSampleResult] = useState<{ appointmentId: string; videoUrl: string } | null>(null)
  const [previewErr, setPreviewErr] = useState<string | null>(null)

  const isOwnerPreview = Boolean(session?.user?.isOwnerPreview)

  useEffect(() => {
    if (isLoading || !isAuthenticated) return
    let active = true
    Promise.all([
      fetch('/api/analytics/doctor').then(r => r.json()).catch(() => null),
      fetch('/api/doctor/settings').then(r => r.json()).catch(() => null),
      fetch('/api/appointments?limit=6').then(r => r.json()).catch(() => null),
    ]).then(([aJson, sJson, apJson]) => {
      if (!active) return
      if (aJson?.success) setAnalytics(aJson.data)
      if (sJson?.success) setSettings(sJson.data)
      if (apJson?.success && Array.isArray(apJson.data)) setAppointments(apJson.data)
    })
    return () => {
      active = false
    }
  }, [isLoading, isAuthenticated])

  async function handleCreatePreviewSample() {
    setSampleLoading(true)
    setPreviewErr(null)
    try {
      const res = await fetch('/api/owner/preview-sample', { method: 'POST' })
      const json = await res.json()
      if (!res.ok || !json.success) {
        setPreviewErr(json.error?.message || t('previewCreateError'))
        return
      }
      setSampleResult({
        appointmentId: json.data.appointmentId,
        videoUrl: json.data.videoUrl,
      })
      const apRes = await fetch('/api/appointments?limit=6')
      const apJson = await apRes.json().catch(() => null)
      if (apJson?.success && Array.isArray(apJson.data)) setAppointments(apJson.data)
    } catch {
      setPreviewErr(t('connectionError'))
    } finally {
      setSampleLoading(false)
    }
  }

  async function handleExitPreview() {
    setExitingPreview(true)
    setPreviewErr(null)
    try {
      const res = await fetch('/api/owner/preview-role', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: 'OWNER' }),
      })
      if (!res.ok) {
        setPreviewErr(t('previewExitError'))
        setExitingPreview(false)
        return
      }
      await update({ previewRole: 'OWNER' })
      router.push('/owner')
    } catch {
      setPreviewErr(t('connectionError'))
      setExitingPreview(false)
    }
  }

  if (isLoading) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center">
        <div className="animate-spin w-8 h-8 border-2 border-emerald-500 border-t-transparent rounded-full" />
      </div>
    )
  }

  const upcomingCount = analytics?.overview?.pendingCount ?? appointments.filter(a => ['PENDING', 'CONFIRMED'].includes(a.status)).length
  const completedCount = analytics?.overview?.completedTotal ?? 0
  const avgRating = analytics?.reviews?.average ?? 0
  const piBalance = analytics?.earnings?.piBalance ?? 0
  const piPendingBalance = analytics?.earnings?.piPendingBalance ?? 0

  return (
    <DashboardShell>
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 sm:py-8">
        {isOwnerPreview && (
          <div className="mb-5 rounded-2xl p-3.5 sm:p-4 bg-gradient-to-r from-purple-500/15 via-indigo-500/10 to-emerald-500/10 border border-purple-400/30">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-purple-200 font-semibold text-sm">
                  {t('previewTitle')}
                </p>
                <p className="text-slate-300 text-xs mt-0.5 line-clamp-2 sm:line-clamp-none">
                  {t('previewDesc')}
                </p>
              </div>
              <div className="flex flex-wrap gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleCreatePreviewSample}
                  disabled={sampleLoading}
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold disabled:opacity-50 transition-all"
                >
                  {sampleLoading ? t('previewCreateLoading') : t('previewCreateBtn')}
                </button>
                <button
                  type="button"
                  onClick={handleExitPreview}
                  disabled={exitingPreview}
                  className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 border border-white/20 text-white text-xs font-semibold disabled:opacity-50 transition-all"
                >
                  {exitingPreview ? t('previewExitLoading') : t('previewExitBtn')}
                </button>
              </div>
            </div>
            {previewErr && (
              <p className="mt-3 text-xs text-red-300">{previewErr}</p>
            )}
            {sampleResult && (
              <div className="mt-3 pt-3 border-t border-white/10 flex flex-wrap items-center gap-3 text-xs">
                <span className="text-emerald-300">
                  {t('previewSampleReady')}
                </span>
                <Link
                  href={sampleResult.videoUrl}
                  className="px-3 py-1.5 rounded-lg bg-purple-600 hover:bg-purple-500 text-white font-semibold"
                >
                  {t('previewOpenVideo')}
                </Link>
                <Link
                  href="/dashboard/doctor/schedule"
                  className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-slate-200 font-medium"
                >
                  {t('previewOpenSchedule')}
                </Link>
              </div>
            )}
          </div>
        )}

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-8">
          <div>
            <h1 className="text-2xl font-bold text-white">
              {settings?.firstName
                ? t('titleWithName', { name: `${settings.firstName} ${settings.lastName ?? ''}`.trim() })
                : t('titleDefault')}
            </h1>
            <p className="text-slate-400 text-sm mt-1">
              {[settings?.specialization, settings?.city].filter(Boolean).join(' · ') || t('subtitleDefault')}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {settings?.id && (
              <>
                <Link
                  href={`/doctors/${settings.id}`}
                  className="px-4 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-teal-300 text-sm font-medium transition-all"
                >
                  <span className="inline-flex items-center gap-1.5"><DashboardIcon name="eye" className="w-4 h-4" /> {t('viewPublicProfile')} {arrow}</span>
                </Link>
                <CopyPublicLink role="DOCTOR" profileId={settings.id} variant="compact" />
              </>
            )}
            <Link
              href="/dashboard/doctor/schedule"
              className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold transition-all"
            >
              <span className="inline-flex items-center gap-1.5"><DashboardIcon name="calendar" className="w-4 h-4" /> {t('bookingsBtn')}</span>
            </Link>
            <Link
              href="/dashboard/doctor/settings"
              className="px-4 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-slate-200 text-sm font-medium transition-all"
            >
              <span className="inline-flex items-center gap-1.5"><DashboardIcon name="settings" className="w-4 h-4" /> {t('settingsBtn')}</span>
            </Link>
          </div>
        </div>

        {settings?.approvalStatus && settings.approvalStatus !== 'APPROVED' && (
          <div className="mb-6 rounded-2xl p-4 bg-amber-500/10 border border-amber-500/25 flex flex-wrap items-center justify-between gap-3">
            <p className="text-amber-200 text-sm inline-flex items-center gap-2">
              <DashboardIcon name="clock" className="w-4 h-4 shrink-0" />
              <span>{t('approvalPendingBanner')}</span>
            </p>
            <Link
              href="/dashboard/doctor/settings"
              className="px-3.5 py-2 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 text-amber-100 text-xs font-semibold"
            >
              {t('settingsBtn')} {arrow}
            </Link>
          </div>
        )}

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 mb-6 sm:mb-8">
          <Link
            href="/dashboard/doctor/schedule"
            className="rounded-2xl p-4 bg-white/[0.03] hover:bg-white/[0.06] border border-white/[0.08] hover:border-amber-400/30 transition-all"
          >
            <p className="text-xs text-slate-400">{t('statsUpcoming')}</p>
            <p className="text-2xl font-bold text-amber-400 mt-1">{upcomingCount}</p>
          </Link>
          <div className="rounded-2xl p-4 bg-white/[0.03] border border-white/[0.08]">
            <p className="text-xs text-slate-400">{t('statsCompleted')}</p>
            <p className="text-2xl font-bold text-emerald-400 mt-1">{completedCount}</p>
          </div>
          <div className="rounded-2xl p-4 bg-white/[0.03] border border-white/[0.08]">
            <p className="text-xs text-slate-400">{t('statsRating')}</p>
            <p className="text-2xl font-bold text-sky-400 mt-1 inline-flex items-center gap-1.5">{avgRating > 0 ? <><DashboardIcon name="star" className="w-5 h-5 text-amber-400" /> {avgRating}</> : '—'}</p>
          </div>
          <Link
            href="/dashboard/doctor/withdrawals"
            className="rounded-2xl p-4 bg-purple-500/10 hover:bg-purple-500/15 border border-purple-500/25 hover:border-purple-400/45 transition-all group"
          >
            <p className="text-xs text-purple-200">{t('statsPiBalance')}</p>
            <p className="text-2xl font-bold text-purple-300 mt-1" dir="ltr">{piBalance.toFixed(4)} π</p>
            <div className="flex flex-wrap items-center justify-between gap-1 mt-1">
              <p className="text-[11px] text-slate-400">{t('statsPiPending')}: <span dir="ltr">{piPendingBalance.toFixed(4)} π</span></p>
              <span className="text-[11px] font-medium text-emerald-300 group-hover:text-emerald-200">{t('withdrawLink')} {arrow}</span>
            </div>
          </Link>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl p-4 bg-orange-500/10 border border-orange-500/25 mb-8">
          <div>
            <p className="text-white text-sm font-semibold">{t('sections.publications.title')}</p>
            <p className="text-slate-400 text-xs mt-1">{t('sections.publications.desc')}</p>
          </div>
          <Link
            href="/dashboard/doctor/publications"
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-orange-600 hover:bg-orange-500 text-white text-sm font-semibold"
          >
            <DashboardIcon name="edit" className="w-4 h-4" /> {t('newPost')}
          </Link>
        </div>

        <div className="rounded-2xl p-5 bg-white/[0.03] border border-white/[0.08] mb-8">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-white font-semibold text-base">
              {t('recentAppointments')}
            </h2>
            <Link href="/dashboard/doctor/schedule" className="text-xs text-emerald-400 hover:underline">
              {t('fullScheduleLink')} {arrow}
            </Link>
          </div>
          {appointments.length === 0 ? (
            <p className="text-slate-400 text-sm py-4">
              {t('noAppointments')}
            </p>
          ) : (
            <div className="space-y-2.5">
              {appointments.map(a => (
                <div
                  key={a.id}
                  className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl bg-white/[0.02] border border-white/[0.06]"
                >
                  <div>
                    <p className="text-white text-sm font-medium">
                      {a.clientName || t('patientFallback')} ·{' '}
                      <span className="text-xs text-slate-400">
                        {new Date(a.scheduledAt).toLocaleString(dateLocale, { dateStyle: 'medium', timeStyle: 'short' })}
                      </span>
                    </p>
                    {a.reason && <p className="text-slate-400 text-xs mt-0.5">{a.reason}</p>}
                  </div>
                  <div className="flex items-center gap-2">
                    {a.canJoinVideo && a.videoJoinPath && (
                      <Link
                        href={a.videoJoinPath}
                        className="px-3 py-1.5 rounded-lg bg-purple-600 hover:bg-purple-500 text-white text-xs font-medium"
                      >
                        <span className="inline-flex items-center gap-1.5"><DashboardIcon name="video" className="w-4 h-4" /> {t('joinVideo')}</span>
                      </Link>
                    )}
                    <Link
                      href={
                        canManagePrescription(a.status)
                          ? prescriptionHref(a.id, 'dashboard')
                          : scheduleAppointmentHref(a.id)
                      }
                      className="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-slate-200 text-xs font-medium"
                    >
                      {t('manageOrRx')}
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="flex items-center justify-between mb-4">
          <h2 className="text-white font-semibold text-base">
            {t('toolsHeading')}
          </h2>
        </div>
        <div className="space-y-6 mb-8">
          {HUB_GROUPS.map(group => (
            <section key={group.id} aria-labelledby={`doctor-group-${group.id}`}>
              <div className="flex items-center gap-3 mb-3">
                <h3
                  id={`doctor-group-${group.id}`}
                  className="text-xs font-semibold text-slate-400 shrink-0"
                >
                  {t(`groups.${group.id}`)}
                </h3>
                <div className="h-px flex-1 bg-white/[0.06]" />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {group.items.map(sec => (
                  <Link
                    key={sec.href}
                    href={sec.href}
                    className="rounded-2xl p-4 bg-white/[0.03] hover:bg-white/[0.06] border border-white/[0.08] hover:border-white/20 transition-all flex items-start gap-3 group"
                  >
                    <div
                      className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
                      style={{ background: `${sec.color}18`, border: `1px solid ${sec.color}33`, color: sec.color }}
                    >
                      <DashboardIcon name={sec.icon} className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-white text-sm font-semibold group-hover:text-emerald-300 transition-colors">
                        {t(`sections.${sec.key}.title`)}
                      </p>
                      <p className="text-slate-400 text-xs mt-1 leading-relaxed">
                        {t(`sections.${sec.key}.desc`)}
                      </p>
                    </div>
                  </Link>
                ))}
              </div>
            </section>
          ))}
        </div>

        <div className="mt-8">
          <FollowerInsights />
        </div>
      </div>
    </DashboardShell>
  )
}
