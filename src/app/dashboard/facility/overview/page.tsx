'use client'

import { useState, useEffect, useCallback } from 'react'
import { useSession } from 'next-auth/react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import DashboardShell from '@/components/dashboard/DashboardShell'
import Link from 'next/link'
import { DashboardIcon, type DashboardIconName } from '@/components/dashboard/DashboardIcon'
import CopyPublicLink from '@/components/profile/CopyPublicLink'
import FollowerInsights from '@/components/follows/FollowerInsights'
import { useAppLocale } from '@/hooks/useAppLocale'

interface FacilityRecentAppointment {
  id: string
  status: string
  scheduledAt: string
  clientName?: string
  doctor?: string | null
  reason?: string | null
}

interface OverviewStats {
  facilityId: string
  name: string
  approvalStatus?: string
  approvalNotes?: string | null
  licenseNumber?: string
  licenseExpiryDate?: string | null
  totalDoctors: number
  activeDoctors: number
  departmentsCount: number
  activeShiftsNow: number
  hasAvailability: boolean
  availabilityDaysCount: number
  totalAppointments: number
  pendingAppointments: number
  confirmedAppointments: number
  completedAppointments: number
  averageRating: number
  totalReviews: number
}

export default function FacilityOverviewPage() {
  const { data: session, status, update } = useSession()
  const router = useRouter()
  const tf = useTranslations('dashboard.facility')
  const ta = useTranslations('dashboard.admin')
  const td = useTranslations('dashboard')
  const tx = useTranslations('dashboardExtra')
  const { dir, dateLocale } = useAppLocale()
  const arrow = dir === 'rtl' ? '←' : '→'
  const isOwnerPreview = Boolean(session?.user?.isOwnerPreview)
  const [exitingPreview, setExitingPreview] = useState(false)
  const [stats, setStats] = useState<OverviewStats | null>(null)
  const [recentAppointments, setRecentAppointments] = useState<FacilityRecentAppointment[]>([])
  const [loading, setLoading] = useState(true)

  const fetchData = useCallback(async () => {
    try {
      const [res, apRes] = await Promise.all([
        fetch('/api/facility/overview', { cache: 'no-store' }),
        fetch('/api/appointments?limit=5', { cache: 'no-store' }).catch(() => null),
      ])
      const data = await res.json()
      if (res.ok && data.data) {
        setStats(data.data as OverviewStats)
      }
      if (apRes?.ok) {
        const apJson = await apRes.json().catch(() => null)
        if (apJson?.success && Array.isArray(apJson.data)) {
          setRecentAppointments(apJson.data as FacilityRecentAppointment[])
        }
      }
    } catch {
      /* ignore */
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (status === 'unauthenticated') {
      router.push('/login')
      return
    }
    if (session && session.user.role !== 'FACILITY') {
      router.push('/unauthorized')
      return
    }
    if (session) void fetchData()
  }, [session, status, router, fetchData])

  async function handleExitPreview() {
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

  const statCards = stats
    ? [
    { label: tf('stat_pending'), value: stats.pendingAppointments, icon: 'clock' as DashboardIconName, color: 'text-amber-400' },
    { label: tf('stat_confirmed'), value: stats.confirmedAppointments, icon: 'calendar' as DashboardIconName, color: 'text-sky-400' },
    { label: tf('stat_on_call_now'), value: stats.activeShiftsNow, icon: 'stethoscope' as DashboardIconName, color: 'text-rose-400' },
    { label: tf('stat_total_appointments'), value: stats.totalAppointments, icon: 'calendar' as DashboardIconName, color: 'text-emerald-400' },
    { label: tf('stat_completed'), value: stats.completedAppointments, icon: 'check' as DashboardIconName, color: 'text-teal-400' },
    { label: tf('stat_doctors'), value: stats.totalDoctors, icon: 'doctor' as DashboardIconName, color: 'text-blue-400' },
    { label: tf('stat_departments'), value: stats.departmentsCount, icon: 'building' as DashboardIconName, color: 'text-indigo-400' },
    { label: tf('stat_rating'), value: `${stats.averageRating.toFixed(1)} (${stats.totalReviews})`, icon: 'star' as DashboardIconName, color: 'text-yellow-400' },
  ]
    : []

  return (
    <DashboardShell>
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-10">
        {isOwnerPreview && (
          <div className="mb-6 rounded-2xl p-4 sm:p-5 bg-gradient-to-r from-indigo-500/15 via-purple-500/10 to-teal-500/10 border border-indigo-400/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <p className="text-indigo-200 font-semibold text-sm">
                {tx('facilityPreviewTitle')}
              </p>
              <p className="text-slate-300 text-xs mt-1">
                {tx('facilityPreviewSubtitle')}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleExitPreview()}
              disabled={exitingPreview}
              className="px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-semibold disabled:opacity-50 transition-all self-start sm:self-auto"
            >
              {exitingPreview ? tx('returningToOwner') : tx('returnToOwnerBtn')}
            </button>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-4 mb-8">
          <div>
            <h1 className="text-2xl font-bold text-white">{tf('overview_title')}</h1>
            <p className="text-slate-400 text-sm mt-1">
              {stats?.name ? `${stats.name} — ` : ''}
              {tf('overview_subtitle')}
            </p>
          </div>
          {stats?.facilityId && (
            <div className="flex flex-wrap items-center gap-2">
              <Link
                href={`/facilities/${stats.facilityId}`}
                className="px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-teal-400 text-xs font-medium"
              >
                {tf('settings_view_public')} {arrow}
              </Link>
              <CopyPublicLink role="FACILITY" profileId={stats.facilityId} variant="compact" />
            </div>
          )}
        </div>

        <FollowerInsights className="mb-6" />

        {loading ? (
          <div className="flex justify-center py-20">
            <div className="animate-spin w-8 h-8 border-2 border-teal-500 border-t-transparent rounded-full" />
          </div>
        ) : (
          <>
            {stats?.approvalStatus && stats.approvalStatus !== 'APPROVED' && (
              <div className="mb-4 rounded-2xl p-4 bg-amber-500/10 border border-amber-500/25 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-amber-200 text-sm font-medium inline-flex items-center gap-1.5">
                    <DashboardIcon name="clock" className="w-4 h-4 shrink-0" />
                    {tf('overview_approval_pending')}
                  </p>
                  {stats.approvalNotes && (
                    <p className="text-amber-100/80 text-xs mt-1">{stats.approvalNotes}</p>
                  )}
                </div>
                <Link
                  href="/dashboard/facility/settings"
                  className="px-4 py-2 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 text-amber-100 text-xs font-semibold"
                >
                  {tf('settings_title')} {arrow}
                </Link>
              </div>
            )}

            {(() => {
              const exp = stats?.licenseExpiryDate ? new Date(stats.licenseExpiryDate) : null
              const daysLeft = exp ? Math.ceil((exp.getTime() - Date.now()) / 86400000) : null
              const licenseExpiringSoon = daysLeft !== null && daysLeft <= 30
              if (!licenseExpiringSoon) return null
              return (
                <div className="mb-4 rounded-2xl p-4 bg-rose-500/10 border border-rose-500/25 flex flex-wrap items-center justify-between gap-3">
                  <p className="text-rose-200 text-sm inline-flex items-center gap-1.5">
                    <DashboardIcon name="file" className="w-4 h-4 shrink-0" />
                    {tf('overview_license_expiring', { days: Math.max(daysLeft ?? 0, 0) })}
                  </p>
                  <Link
                    href="/dashboard/facility/settings"
                    className="px-4 py-2 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 text-rose-100 text-xs font-semibold"
                  >
                    {tf('settings_title')} {arrow}
                  </Link>
                </div>
              )
            })()}

            {stats && !stats.hasAvailability && (
              <div className="mb-6 rounded-2xl p-4 bg-amber-500/10 border border-amber-500/25 flex flex-wrap items-center justify-between gap-3">
                <p className="text-amber-300 text-sm inline-flex items-center gap-1.5"><DashboardIcon name="clock" className="w-4 h-4 shrink-0" /> {tf('overview_setup_availability_hint')}</p>
                <Link
                  href="/dashboard/facility/availability"
                  className="px-4 py-2 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 text-xs font-semibold"
                >
                  {tf('availability_title')} {arrow}
                </Link>
              </div>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mb-8">
              {statCards.map((s) => (
                <div key={s.label} className="bg-white/[0.03] border border-white/[0.08] rounded-2xl p-5">
                  <div className={`mb-2 ${s.color}`}><DashboardIcon name={s.icon} className="w-6 h-6" /></div>
                  <p className={`text-2xl font-bold ${s.color}`}>{s.value}</p>
                  <p className="text-slate-400 text-sm mt-1">{s.label}</p>
                </div>
              ))}
            </div>

            <div className="rounded-2xl p-5 bg-white/[0.03] border border-white/[0.08] mb-8">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-white font-semibold text-base">{tf('overview_recent_appointments')}</h2>
                <Link href="/dashboard/facility/appointments" className="text-xs text-teal-400 hover:underline">
                  {tf('overview_view_all_appointments')} {arrow}
                </Link>
              </div>
              {recentAppointments.length === 0 ? (
                <p className="text-slate-400 text-sm py-3">{tf('overview_no_appointments')}</p>
              ) : (
                <div className="space-y-2.5">
                  {recentAppointments.map((a) => (
                    <div
                      key={a.id}
                      className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl bg-white/[0.02] border border-white/[0.06]"
                    >
                      <div className="min-w-0">
                        <p className="text-white text-sm font-medium truncate">
                          {a.clientName || '—'} ·{' '}
                          <span className="text-xs text-slate-400">
                            {new Date(a.scheduledAt).toLocaleString(dateLocale, { dateStyle: 'medium', timeStyle: 'short' })}
                          </span>
                        </p>
                        {(a.doctor || a.reason) && (
                          <p className="text-slate-400 text-xs mt-0.5 truncate">
                            {[a.doctor, a.reason].filter(Boolean).join(' · ')}
                          </p>
                        )}
                      </div>
                      <Link
                        href="/dashboard/facility/appointments"
                        className="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-slate-200 text-xs font-medium shrink-0"
                      >
                        {tf('appointments_title')} {arrow}
                      </Link>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <h2 className="text-white font-semibold text-base mb-4">{tf('overview_quick_actions')}</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Link
                href="/dashboard/facility/appointments"
                className="bg-white/[0.03] border border-white/[0.08] hover:border-white/20 rounded-2xl p-5 flex items-center gap-4 transition-all group"
              >
                <div className="w-12 h-12 rounded-xl bg-emerald-500/20 text-emerald-300 flex items-center justify-center group-hover:scale-110 transition-transform">
                  <DashboardIcon name="clipboard" className="w-6 h-6" />
                </div>
                <div>
                  <p className="text-white font-medium">{tf('appointments_title')}</p>
                  <p className="text-slate-400 text-sm">{ta('appointments_desc')}</p>
                </div>
              </Link>
              <Link
                href="/dashboard/facility/on-call"
                className="bg-white/[0.03] border border-white/[0.08] hover:border-white/20 rounded-2xl p-5 flex items-center gap-4 transition-all group"
              >
                <div className="w-12 h-12 rounded-xl bg-rose-500/20 text-rose-300 flex items-center justify-center group-hover:scale-110 transition-transform">
                  <DashboardIcon name="calendar" className="w-6 h-6" />
                </div>
                <div>
                  <p className="text-white font-medium">{tf('on_call_title')}</p>
                  <p className="text-slate-400 text-sm">{tf('on_call_subtitle')}</p>
                </div>
              </Link>
              <Link
                href="/dashboard/facility/doctors"
                className="bg-white/[0.03] border border-white/[0.08] hover:border-white/20 rounded-2xl p-5 flex items-center gap-4 transition-all group"
              >
                <div className="w-12 h-12 rounded-xl bg-blue-500/20 text-blue-300 flex items-center justify-center group-hover:scale-110 transition-transform">
                  <DashboardIcon name="stethoscope" className="w-6 h-6" />
                </div>
                <div>
                  <p className="text-white font-medium">{td('manage_doctors')}</p>
                  <p className="text-slate-400 text-sm">{ta('manage_doctors_desc')}</p>
                </div>
              </Link>
              <Link
                href="/dashboard/facility/department-doctors"
                className="bg-white/[0.03] border border-white/[0.08] hover:border-white/20 rounded-2xl p-5 flex items-center gap-4 transition-all group"
              >
                <div className="w-12 h-12 rounded-xl bg-cyan-500/20 text-cyan-300 flex items-center justify-center group-hover:scale-110 transition-transform">
                  <DashboardIcon name="doctor" className="w-6 h-6" />
                </div>
                <div>
                  <p className="text-white font-medium">{tf('dept_doctors_title')}</p>
                  <p className="text-slate-400 text-sm">{tf('dept_doctors_subtitle')}</p>
                </div>
              </Link>
              <Link
                href="/dashboard/facility/departments"
                className="bg-white/[0.03] border border-white/[0.08] hover:border-white/20 rounded-2xl p-5 flex items-center gap-4 transition-all group"
              >
                <div className="w-12 h-12 rounded-xl bg-amber-500/20 text-amber-300 flex items-center justify-center group-hover:scale-110 transition-transform">
                  <DashboardIcon name="building" className="w-6 h-6" />
                </div>
                <div>
                  <p className="text-white font-medium">{tf('departments_title')}</p>
                  <p className="text-slate-400 text-sm">{tf('departments_subtitle')}</p>
                </div>
              </Link>
              <Link
                href="/dashboard/facility/availability"
                className="bg-white/[0.03] border border-white/[0.08] hover:border-white/20 rounded-2xl p-5 flex items-center gap-4 transition-all group"
              >
                <div className="w-12 h-12 rounded-xl bg-teal-500/20 text-teal-300 flex items-center justify-center group-hover:scale-110 transition-transform">
                  <DashboardIcon name="clock" className="w-6 h-6" />
                </div>
                <div>
                  <p className="text-white font-medium">{tf('availability_title')}</p>
                  <p className="text-slate-400 text-sm">{tf('availability_subtitle')}</p>
                </div>
              </Link>
              <Link
                href="/dashboard/facility/labs"
                className="bg-white/[0.03] border border-white/[0.08] hover:border-white/20 rounded-2xl p-5 flex items-center gap-4 transition-all group"
              >
                <div className="w-12 h-12 rounded-xl bg-cyan-500/20 text-cyan-300 flex items-center justify-center group-hover:scale-110 transition-transform">
                  <DashboardIcon name="flask" className="w-6 h-6" />
                </div>
                <div>
                  <p className="text-white font-medium">{tf('labs_title')}</p>
                  <p className="text-slate-400 text-sm">{tf('labs_subtitle')}</p>
                </div>
              </Link>
              <Link
                href="/dashboard/facility/referrals"
                className="bg-white/[0.03] border border-white/[0.08] hover:border-white/20 rounded-2xl p-5 flex items-center gap-4 transition-all group"
              >
                <div className="w-12 h-12 rounded-xl bg-indigo-500/20 text-indigo-300 flex items-center justify-center group-hover:scale-110 transition-transform">
                  <DashboardIcon name="handshake" className="w-6 h-6" />
                </div>
                <div>
                  <p className="text-white font-medium">{tf('referrals_title')}</p>
                  <p className="text-slate-400 text-sm">{tf('referrals_subtitle')}</p>
                </div>
              </Link>
              <Link
                href="/dashboard/facility/reviews"
                className="bg-white/[0.03] border border-white/[0.08] hover:border-white/20 rounded-2xl p-5 flex items-center gap-4 transition-all group"
              >
                <div className="w-12 h-12 rounded-xl bg-yellow-500/20 text-yellow-300 flex items-center justify-center group-hover:scale-110 transition-transform">
                  <DashboardIcon name="star" className="w-6 h-6" />
                </div>
                <div>
                  <p className="text-white font-medium">{tf('reviews_title')}</p>
                  <p className="text-slate-400 text-sm">{tf('reviews_subtitle')}</p>
                </div>
              </Link>
              <Link
                href="/dashboard/facility/settings"
                className="bg-white/[0.03] border border-white/[0.08] hover:border-white/20 rounded-2xl p-5 flex items-center gap-4 transition-all group"
              >
                <div className="w-12 h-12 rounded-xl bg-violet-500/20 text-violet-300 flex items-center justify-center group-hover:scale-110 transition-transform">
                  <DashboardIcon name="settings" className="w-6 h-6" />
                </div>
                <div>
                  <p className="text-white font-medium">{tf('settings_title')}</p>
                  <p className="text-slate-400 text-sm">{tf('settings_subtitle')}</p>
                </div>
              </Link>
            </div>
          </>
        )}
      </div>
    </DashboardShell>
  )
}
