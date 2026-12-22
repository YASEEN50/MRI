'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useSession } from 'next-auth/react'
import { useTranslations } from 'next-intl'
import { Role } from '@prisma/client'
import Navbar from '@/components/common/Navbar'
import { DashboardIcon, type DashboardIconName } from '@/components/dashboard/DashboardIcon'
import { LiveClock } from '@/components/dashboard/LiveClock'
import { useRequireAuth } from '@/hooks/useRequireAuth'
import { useAppLocale } from '@/hooks/useAppLocale'

interface Stats {
  totalUsers: number
  totalDoctors: number
  totalClients: number
  totalFacilities: number
  totalAdmins?: number
  suspendedUsers?: number
  pendingDoctors: number
  pendingFacilities: number
  pendingPublications: number
  pendingAds?: number
  pendingReports?: number
  openTickets?: number
  suspiciousDocs?: number
  totalAppointments: number
  completedAppointments: number
  totalReviews: number
  platformRevenue?: number | null
}

interface FinanceSummary {
  totalPlatformRevenue: number
  grossVolumePi: number
  escrowPendingPi: number
  doctorPayableBalancePi: number
  pendingWithdrawalsCount: number
  pendingWithdrawalsPi: number
  pendingRefundsCount: number
  pendingRefundsPi: number
  platformFeeRate: number
}

interface OwnerStatCard {
  label: string
  value: number
  icon: DashboardIconName
  accentClass: string
  cardClass: string
  sub: string
  href: string | null
}

interface OwnerQuickAction {
  href: string
  icon: DashboardIconName
  label: string
  desc: string
  iconClass: string
}

export default function OwnerDashboard() {
  const { session, isLoading, isAuthenticated } = useRequireAuth({ roles: [Role.OWNER] })
  const { update } = useSession()
  const router = useRouter()
  const { locale, dir, dateLocale } = useAppLocale()
  const to = useTranslations('owner')

  const [stats, setStats] = useState<Stats | null>(null)
  const [finance, setFinance] = useState<FinanceSummary | null>(null)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [statsError, setStatsError] = useState(false)
  const [financeError, setFinanceError] = useState(false)
  const [enteringPreview, setEnteringPreview] = useState<'DOCTOR' | 'FACILITY' | 'CLIENT' | null>(null)
  const [previewErr, setPreviewErr] = useState('')

  const arrow = dir === 'rtl' ? '←' : '→'

  async function handleEnterPreview(targetRole: 'DOCTOR' | 'FACILITY' | 'CLIENT') {
    if (enteringPreview) return
    setEnteringPreview(targetRole)
    setPreviewErr('')
    try {
      const res = await fetch('/api/owner/preview-role', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: targetRole }),
      })
      const json = await res.json().catch(() => null)
      if (!res.ok || !json?.success) {
        setPreviewErr(json?.error?.message || to('preview_error'))
        setEnteringPreview(null)
        return
      }
      await update({ previewRole: targetRole })
      router.push(
        targetRole === 'FACILITY'
          ? '/dashboard/facility/overview'
          : targetRole === 'CLIENT'
            ? '/dashboard/client/appointments'
            : '/dashboard/doctor',
      )
    } catch {
      setPreviewErr(to('connection_error'))
      setEnteringPreview(null)
    }
  }

  const loadDashboardData = useCallback(async (isManual = false) => {
    if (isManual) setRefreshing(true)
    setStatsError(false)
    setFinanceError(false)
    try {
      const [sRes, fRes] = await Promise.all([
        fetch('/api/admin/stats', { cache: 'no-store' }).catch(() => null),
        fetch('/api/owner/finance', { cache: 'no-store' }).catch(() => null),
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

      if (fRes && fRes.ok) {
        const fJson = await fRes.json().catch(() => null)
        if (fJson?.success && fJson.data?.summary) {
          setFinance(fJson.data.summary)
        } else {
          setFinanceError(true)
        }
      } else {
        setFinanceError(true)
      }
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [])

  useEffect(() => {
    if (isLoading || !isAuthenticated) return
    void loadDashboardData(false)
  }, [isLoading, isAuthenticated, loadDashboardData])

  if (isLoading || loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="flex flex-col items-center gap-3">
          <div className="animate-spin w-10 h-10 border-2 border-primary border-t-transparent rounded-full" />
          <p className="text-slate-500 text-sm">{to('loading')}</p>
        </div>
      </div>
    )
  }

  const completionRate = stats?.totalAppointments
    ? Math.round((stats.completedAppointments / stats.totalAppointments) * 100)
    : 0
  const pendingDoctors = stats?.pendingDoctors ?? 0
  const pendingFacilities = stats?.pendingFacilities ?? 0
  const pendingTotal = pendingDoctors + pendingFacilities
  const pendingPublications = stats?.pendingPublications ?? 0
  const pendingAds = stats?.pendingAds ?? 0
  const pendingReports = stats?.pendingReports ?? 0
  const openTickets = stats?.openTickets ?? 0
  const suspiciousDocs = stats?.suspiciousDocs ?? 0
  const reviewTotal = pendingTotal + pendingPublications + pendingAds + pendingReports + openTickets
  const doctorApprovalRate = stats?.totalDoctors
    ? Math.round(((stats.totalDoctors - pendingDoctors) / stats.totalDoctors) * 100)
    : 0
  const activityPct = Math.min(100, Math.round((stats?.totalAppointments ?? 0) / 5))

  const statCards: OwnerStatCard[] = [
    {
      label: to('stat_users'),
      value: stats?.totalUsers ?? 0,
      icon: 'users',
      accentClass: 'text-indigo-400',
      cardClass: 'bg-indigo-500/10 border-indigo-500/25',
      sub: `${(stats?.totalClients ?? 0).toLocaleString('en-US')} ${to('stat_patients')}`,
      href: '/owner/users',
    },
    {
      label: to('stat_doctors'),
      value: stats?.totalDoctors ?? 0,
      icon: 'doctor',
      accentClass: 'text-emerald-400',
      cardClass: 'bg-emerald-500/10 border-emerald-500/25',
      sub: `${pendingDoctors.toLocaleString('en-US')} ${to('stat_pending')}`,
      href: '/admin/doctors',
    },
    {
      label: to('stat_facilities'),
      value: stats?.totalFacilities ?? 0,
      icon: 'hospital',
      accentClass: 'text-blue-400',
      cardClass: 'bg-blue-500/10 border-blue-500/25',
      sub: `${pendingFacilities.toLocaleString('en-US')} ${to('stat_pending')}`,
      href: '/admin/facilities',
    },
    {
      label: to('stat_appointments'),
      value: stats?.totalAppointments ?? 0,
      icon: 'calendar',
      accentClass: 'text-amber-400',
      cardClass: 'bg-amber-500/10 border-amber-500/25',
      sub: `${completionRate}% ${to('stat_completed_pct')}`,
      href: null,
    },
    {
      label: to('stat_completed'),
      value: stats?.completedAppointments ?? 0,
      icon: 'check',
      accentClass: 'text-teal-400',
      cardClass: 'bg-teal-500/10 border-teal-500/25',
      sub: to('stat_successful'),
      href: null,
    },
    {
      label: to('stat_reviews'),
      value: stats?.totalReviews ?? 0,
      icon: 'star',
      accentClass: 'text-orange-400',
      cardClass: 'bg-orange-500/10 border-orange-500/25',
      sub: to('stat_rating'),
      href: null,
    },
  ]

  const quickActions: OwnerQuickAction[] = [
    { href: '/owner/finance', icon: 'banknote', label: to('qa_finance'), desc: to('qa_finance_desc'), iconClass: 'text-emerald-400 bg-emerald-500/15 border-emerald-500/30' },
    { href: '/owner/audit-logs', icon: 'scroll', label: to('qa_audit'), desc: to('qa_audit_desc'), iconClass: 'text-indigo-300 bg-indigo-500/15 border-indigo-500/30' },
    { href: '/owner/settings', icon: 'settings', label: to('qa_settings'), desc: to('qa_settings_desc'), iconClass: 'text-violet-300 bg-violet-500/15 border-violet-500/30' },
    { href: '/owner/users', icon: 'users', label: to('qa_users'), desc: `${(stats?.totalUsers ?? 0).toLocaleString('en-US')} · ${(stats?.totalClients ?? 0).toLocaleString('en-US')} ${to('stat_patients')}`, iconClass: 'text-indigo-400 bg-indigo-500/15 border-indigo-500/30' },
    { href: '/owner/assign-admin', icon: 'shield', label: to('qa_admins'), desc: to('qa_admins_desc'), iconClass: 'text-blue-300 bg-blue-500/15 border-blue-500/30' },
    { href: '/owner/account-actions', icon: 'scale', label: to('qa_accounts'), desc: to('qa_accounts_desc'), iconClass: 'text-red-400 bg-red-500/15 border-red-500/30' },
    { href: '/owner/withdrawals', icon: 'banknote', label: to('qa_withdrawals'), desc: finance?.pendingWithdrawalsCount ? `${finance.pendingWithdrawalsCount} ${to('stat_pending')}` : to('qa_withdrawals_desc'), iconClass: 'text-emerald-300 bg-emerald-500/15 border-emerald-500/30' },
    { href: '/owner/patient-refunds', icon: 'undo', label: to('qa_refunds'), desc: finance?.pendingRefundsCount ? `${finance.pendingRefundsCount} ${to('stat_pending')}` : to('qa_refunds_desc'), iconClass: 'text-sky-300 bg-sky-500/15 border-sky-500/30' },
    { href: '/owner/moderation', icon: 'search', label: to('qa_moderation'), desc: pendingReports > 0 ? `${pendingReports} ${to('stat_pending')}` : to('qa_moderation_desc'), iconClass: 'text-rose-400 bg-rose-500/15 border-rose-500/30' },
    { href: '/owner/ads', icon: 'megaphone', label: to('qa_ads'), desc: pendingAds > 0 ? `${pendingAds} ${to('stat_pending')}` : to('qa_ads_desc'), iconClass: 'text-amber-300 bg-amber-500/15 border-amber-500/30' },
    { href: '/owner/premio-settings', icon: 'gem', label: to('qa_premio'), desc: to('qa_premio_desc'), iconClass: 'text-purple-300 bg-purple-500/15 border-purple-500/30' },
    { href: '/owner/give-premio', icon: 'gift', label: to('qa_give_premio'), desc: to('qa_give_premio_desc'), iconClass: 'text-teal-300 bg-teal-500/15 border-teal-500/30' },
    { href: '/owner/risk-config', icon: 'bolt', label: to('qa_risk'), desc: to('qa_risk_desc'), iconClass: 'text-amber-400 bg-amber-500/15 border-amber-500/30' },
    { href: '/admin/verification-v2', icon: 'lock', label: to('qa_verify'), desc: `${pendingTotal} ${to('stat_pending')}`, iconClass: 'text-red-300 bg-red-500/15 border-red-500/30' },
    { href: '/admin/publications', icon: 'file', label: to('qa_publications'), desc: pendingPublications > 0 ? `${pendingPublications} ${to('stat_pending')}` : to('qa_publications_desc'), iconClass: 'text-orange-300 bg-orange-500/15 border-orange-500/30' },
    { href: '/dashboard/support', icon: 'ticket', label: to('qa_support'), desc: openTickets > 0 ? `${openTickets} ${to('stat_pending')}` : to('qa_support_desc'), iconClass: 'text-cyan-300 bg-cyan-500/15 border-cyan-500/30' },
    { href: '/dashboard/client/appointments', icon: 'stethoscope', label: to('qa_my_care'), desc: to('qa_my_care_desc'), iconClass: 'text-teal-400 bg-teal-500/15 border-teal-500/30' },
  ]

  const systemLinks: Array<{ href: string; icon: DashboardIconName; label: string; badge: number }> = [
    { href: '/admin/verification-v2', icon: 'lock', label: to('qa_verify'), badge: pendingTotal },
    { href: '/admin/suspicious-documents', icon: 'microscope', label: to('suspicious_docs'), badge: suspiciousDocs },
    { href: '/admin/fraud-events', icon: 'alert', label: to('fraud_events'), badge: 0 },
    { href: '/admin/intelligence', icon: 'radar', label: to('fraud_intelligence'), badge: 0 },
    { href: '/admin', icon: 'shield', label: to('admin_hub'), badge: 0 },
    { href: '/owner/finance', icon: 'banknote', label: to('qa_finance'), badge: 0 },
    { href: '/owner/audit-logs', icon: 'scroll', label: to('qa_audit'), badge: 0 },
    { href: '/owner/settings', icon: 'settings', label: to('qa_settings'), badge: 0 },
  ]

  return (
    <div className="min-h-screen bg-background" dir={dir}>
      <Navbar locale={locale} />
      <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-8 pb-24 md:py-8">
        <div className="flex flex-wrap items-center justify-between gap-4 mb-8">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl flex items-center justify-center bg-primary/15 border border-primary/25 text-primary">
              <DashboardIcon name="crown" className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-2xl font-bold text-white">{to('title')}</h1>
              <p className="text-slate-400 text-sm">{session?.user?.email ?? session?.user?.piUsername}</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={refreshing}
              onClick={() => void loadDashboardData(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium bg-white/5 hover:bg-white/10 border border-white/10 text-slate-200 disabled:opacity-50 transition-colors"
            >
              <DashboardIcon name="refresh" className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              {to('refresh')}
            </button>
            <button
              type="button"
              onClick={() => void handleEnterPreview('DOCTOR')}
              disabled={enteringPreview !== null}
              className="px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold bg-emerald-600 hover:bg-emerald-500 text-white transition-all disabled:opacity-50"
            >
              {enteringPreview === 'DOCTOR' ? to('switching') : to('preview_doctor')}
            </button>
            <button
              type="button"
              onClick={() => void handleEnterPreview('FACILITY')}
              disabled={enteringPreview !== null}
              className="px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold bg-indigo-600 hover:bg-indigo-500 text-white transition-all disabled:opacity-50"
            >
              {enteringPreview === 'FACILITY' ? to('switching') : to('preview_facility')}
            </button>
            <button
              type="button"
              onClick={() => void handleEnterPreview('CLIENT')}
              disabled={enteringPreview !== null}
              className="px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold bg-sky-600 hover:bg-sky-500 text-white transition-all disabled:opacity-50"
            >
              {enteringPreview === 'CLIENT' ? to('switching') : to('preview_client')}
            </button>
            <LiveClock dateLocale={dateLocale} />
          </div>
        </div>

        {previewErr && (
          <div className="mb-4 px-4 py-3 rounded-xl bg-red-500/10 border border-red-500/25 text-red-300 text-sm">
            {previewErr}
          </div>
        )}

        {statsError && (
          <div className="mb-4 px-4 py-3 rounded-xl bg-red-500/10 border border-red-500/25 flex flex-wrap items-center justify-between gap-3">
            <p className="text-red-300 text-sm">{to('stats_error')}</p>
            <button
              type="button"
              onClick={() => void loadDashboardData(true)}
              className="px-3 py-1.5 rounded-lg text-xs font-medium bg-red-500/20 hover:bg-red-500/30 text-red-200 transition-colors"
            >
              {to('retry')}
            </button>
          </div>
        )}

        {financeError && (
          <div className="mb-4 px-4 py-3 rounded-xl bg-amber-500/10 border border-amber-500/25 flex flex-wrap items-center justify-between gap-3">
            <p className="text-amber-300 text-sm">{to('finance_error')}</p>
            <button
              type="button"
              onClick={() => void loadDashboardData(true)}
              className="px-3 py-1.5 rounded-lg text-xs font-medium bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 transition-colors"
            >
              {to('retry')}
            </button>
          </div>
        )}

        <div className="rounded-2xl p-5 mb-6 bg-gradient-to-r from-emerald-500/10 via-teal-500/5 to-indigo-500/10 border border-emerald-500/25">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div className="flex items-center gap-2 text-emerald-300">
              <DashboardIcon name="gem" className="w-5 h-5" />
              <h2 className="text-white font-semibold text-sm sm:text-base">{to('treasury_title')}</h2>
            </div>
            <Link
              href="/owner/finance"
              className="text-xs px-3 py-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/30 text-emerald-300 transition-all"
            >
              {to('treasury_details')} {arrow}
            </Link>
          </div>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-xl p-3.5 bg-white/[0.04] border border-white/[0.08]">
              <p className="text-xs text-slate-400">{to('treasury_net_revenue')}</p>
              <p className="text-xl font-bold text-emerald-400 mt-1 tabular-nums" dir="ltr">
                {(finance?.totalPlatformRevenue ?? stats?.platformRevenue ?? 0).toFixed(4)} π
              </p>
              <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                {to('treasury_fee_rate')}: {((finance?.platformFeeRate ?? 0.05) * 100).toFixed(1)}%
              </p>
            </div>
            <div className="rounded-xl p-3.5 bg-white/[0.04] border border-white/[0.08]">
              <p className="text-xs text-slate-400">{to('treasury_gross')}</p>
              <p className="text-xl font-bold text-white mt-1 tabular-nums" dir="ltr">
                {(finance?.grossVolumePi ?? 0).toFixed(4)} π
              </p>
              <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                {to('treasury_escrow')}: {(finance?.escrowPendingPi ?? 0).toFixed(4)} π
              </p>
            </div>
            <div className="rounded-xl p-3.5 bg-white/[0.04] border border-white/[0.08]">
              <p className="text-xs text-slate-400">{to('treasury_doctor_payable')}</p>
              <p className="text-xl font-bold text-amber-300 mt-1 tabular-nums" dir="ltr">
                {(finance?.doctorPayableBalancePi ?? 0).toFixed(4)} π
              </p>
              <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                {finance?.pendingWithdrawalsCount ?? 0} {to('treasury_withdrawals_pending')}
              </p>
            </div>
            <div className="rounded-xl p-3.5 bg-white/[0.04] border border-white/[0.08]">
              <p className="text-xs text-slate-400">{to('treasury_pending_payouts')}</p>
              <p className="text-xl font-bold text-sky-300 mt-1 tabular-nums" dir="ltr">
                {((finance?.pendingWithdrawalsPi ?? 0) + (finance?.pendingRefundsPi ?? 0)).toFixed(4)} π
              </p>
              <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                {finance?.pendingRefundsCount ?? 0} {to('treasury_refunds_pending')}
              </p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 mb-6">
          {statCards.map((c) => {
            const inner = (
              <>
                <div className={`mb-3 ${c.accentClass}`}>
                  <DashboardIcon name={c.icon} className="w-6 h-6" />
                </div>
                <p className="text-2xl font-bold text-white tabular-nums" dir="ltr">
                  {c.value.toLocaleString('en-US')}
                </p>
                <p className={`text-xs font-semibold mt-0.5 mb-1 ${c.accentClass}`}>{c.label}</p>
                <p className="text-xs text-slate-500">{c.sub}</p>
              </>
            )
            const cls = `rounded-2xl p-4 border transition-all hover:scale-[1.02] ${c.cardClass} ${c.href ? 'cursor-pointer' : 'cursor-default'}`
            return c.href ? (
              <Link key={c.label} href={c.href} className={cls}>
                {inner}
              </Link>
            ) : (
              <div key={c.label} className={cls}>
                {inner}
              </div>
            )
          })}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
          {[
            { label: to('rate_completion'), pct: completionRate, barClass: 'bg-emerald-500', sub: `${(stats?.completedAppointments ?? 0).toLocaleString('en-US')} / ${(stats?.totalAppointments ?? 0).toLocaleString('en-US')}` },
            { label: to('rate_doctors'), pct: doctorApprovalRate, barClass: 'bg-indigo-500', sub: `${((stats?.totalDoctors ?? 0) - pendingDoctors).toLocaleString('en-US')} ${to('approved_label')}` },
            { label: to('rate_activity'), pct: activityPct, barClass: 'bg-amber-500', sub: to('based_on_apts') },
          ].map((bar) => (
            <div key={bar.label} className="rounded-2xl p-5 mpi-card">
              <div className="flex justify-between items-baseline mb-2">
                <p className="text-slate-400 text-xs">{bar.label}</p>
                <p className="text-white font-bold text-lg tabular-nums" dir="ltr">
                  {Math.round(bar.pct)}%
                </p>
              </div>
              <div className="h-2 rounded-full mb-2 bg-white/10 overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-700 ${bar.barClass}`}
                  style={{ width: `${Math.round(bar.pct)}%` }}
                />
              </div>
              <p className="text-slate-500 text-xs tabular-nums">{bar.sub}</p>
            </div>
          ))}
        </div>

        {reviewTotal > 0 && (
          <div className="rounded-2xl p-4 mb-6 flex flex-wrap items-center justify-between gap-3 bg-warning/10 border border-warning/20">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-500/15 text-amber-300 flex items-center justify-center shrink-0">
                <DashboardIcon name="alert" className="w-5 h-5" />
              </div>
              <div>
                <p className="text-amber-300 font-medium text-sm">{to('pending_alert', { count: reviewTotal })}</p>
                <p className="text-amber-400/70 text-xs">
                  {pendingDoctors} {to('stat_doctors')} · {pendingFacilities} {to('stat_facilities')}
                  {pendingPublications > 0 ? ` · ${pendingPublications} ${to('qa_publications')}` : ''}
                  {pendingAds > 0 ? ` · ${pendingAds} ${to('qa_ads')}` : ''}
                  {pendingReports > 0 ? ` · ${pendingReports} ${to('qa_moderation')}` : ''}
                  {openTickets > 0 ? ` · ${openTickets} ${to('qa_support')}` : ''}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {pendingPublications > 0 && (
                <Link href="/admin/publications" className="px-3.5 py-2 rounded-xl text-xs font-medium bg-orange-500/20 text-orange-300 border border-orange-500/30">
                  {to('qa_publications')}
                </Link>
              )}
              {pendingAds > 0 && (
                <Link href="/owner/ads" className="px-3.5 py-2 rounded-xl text-xs font-medium bg-amber-500/20 text-amber-200 border border-amber-500/30">
                  {to('qa_ads')}
                </Link>
              )}
              {pendingReports > 0 && (
                <Link href="/owner/moderation" className="px-3.5 py-2 rounded-xl text-xs font-medium bg-rose-500/20 text-rose-200 border border-rose-500/30">
                  {to('qa_moderation')}
                </Link>
              )}
              {openTickets > 0 && (
                <Link href="/dashboard/support" className="px-3.5 py-2 rounded-xl text-xs font-medium bg-cyan-500/20 text-cyan-200 border border-cyan-500/30">
                  {to('qa_support')}
                </Link>
              )}
              {pendingTotal > 0 && (
                <Link href="/dashboard/admin/pending" className="px-3.5 py-2 rounded-xl text-xs font-medium bg-warning/25 text-warning border border-warning/30">
                  {to('pending_requests_btn')}
                </Link>
              )}
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2">
            <h2 className="text-white font-semibold mb-4 flex items-center gap-2 text-sm">
              <span className="w-1 h-4 rounded-full bg-primary inline-block" />
              {to('quick_actions')}
            </h2>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {quickActions.map((a) => (
                <Link
                  key={a.href}
                  href={a.href}
                  className="rounded-2xl p-4 flex flex-col gap-3 transition-all hover:scale-[1.03] group mpi-card"
                >
                  <div className={`w-10 h-10 rounded-xl border flex items-center justify-center ${a.iconClass}`}>
                    <DashboardIcon name={a.icon} className="w-5 h-5" />
                  </div>
                  <div>
                    <p className="text-white text-sm font-medium group-hover:text-accent transition-colors">
                      {a.label}
                    </p>
                    <p className="text-slate-500 text-xs mt-0.5">{a.desc}</p>
                  </div>
                </Link>
              ))}
            </div>
          </div>

          <div>
            <h2 className="text-white font-semibold mb-4 flex items-center gap-2 text-sm">
              <span className="w-1 h-4 rounded-full bg-primary inline-block" />
              {to('system_management')}
            </h2>
            <div className="rounded-2xl overflow-hidden mpi-card">
              {systemLinks.map((item, i) => (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`flex items-center justify-between px-4 py-3 hover:bg-white/5 transition-all group ${i > 0 ? 'border-t border-white/5' : ''}`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="text-slate-400 group-hover:text-accent transition-colors shrink-0">
                      <DashboardIcon name={item.icon} className="w-4 h-4" />
                    </span>
                    <span className="text-slate-300 text-sm group-hover:text-white transition-colors truncate">
                      {item.label}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {item.badge > 0 && (
                      <span className="text-xs px-2 py-0.5 rounded-full tabular-nums bg-warning/20 text-warning" dir="ltr">
                        {item.badge.toLocaleString('en-US')}
                      </span>
                    )}
                    <span className="text-slate-600 group-hover:text-slate-400 text-xs">{arrow}</span>
                  </div>
                </Link>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
