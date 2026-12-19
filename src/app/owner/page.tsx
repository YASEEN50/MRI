'use client'
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useSession } from 'next-auth/react'
import { useTranslations } from 'next-intl'
import { Role } from '@prisma/client'
import Navbar from '@/components/common/Navbar'
import { useRequireAuth } from '@/hooks/useRequireAuth'
import { useAppLocale } from '@/hooks/useAppLocale'

interface Stats {
  totalUsers: number; totalDoctors: number; totalClients: number; totalFacilities: number
  totalAdmins?: number; suspendedUsers?: number
  pendingDoctors: number; pendingFacilities: number; pendingPublications: number
  totalAppointments: number; completedAppointments: number; totalReviews: number; platformRevenue?: number
}
interface FinanceSummary {
  totalPlatformRevenue: number; grossVolumePi: number; escrowPendingPi: number; doctorPayableBalancePi: number
  pendingWithdrawalsCount: number; pendingWithdrawalsPi: number; pendingRefundsCount: number; pendingRefundsPi: number; platformFeeRate: number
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
  const [statsError, setStatsError] = useState(false)
  const [time, setTime] = useState(new Date())
  const [enteringPreview, setEnteringPreview] = useState<'DOCTOR' | 'FACILITY' | null>(null)
  const [previewErr, setPreviewErr] = useState('')

  async function handleEnterPreview(targetRole: 'DOCTOR' | 'FACILITY') {
    if (enteringPreview) return
    setEnteringPreview(targetRole)
    setPreviewErr('')
    try {
      const res = await fetch('/api/owner/preview-role', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ role: targetRole }),
      })
      const json = await res.json().catch(() => null)
      if (!res.ok || !json?.success) {
        setPreviewErr(json?.error?.message || to('preview_error'))
        setEnteringPreview(null)
        return
      }
      await update({ previewRole: targetRole })
      router.push(targetRole === 'FACILITY' ? '/dashboard/facility/overview' : '/dashboard/doctor')
    } catch {
      setPreviewErr(to('connection_error'))
      setEnteringPreview(null)
    }
  }

  const loadDashboardData = useCallback(async () => {
    setStatsError(false)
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
        if (fJson?.data?.summary) setFinance(fJson.data.summary)
      }
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (isLoading || !isAuthenticated) return
    void loadDashboardData()
  }, [isLoading, isAuthenticated, loadDashboardData])

  useEffect(() => {
    const t = setInterval(() => setTime(new Date()), 1000)
    return () => clearInterval(t)
  }, [])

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

  const completionRate = stats?.totalAppointments ? Math.round((stats.completedAppointments / stats.totalAppointments) * 100) : 0
  const pendingTotal = (stats?.pendingDoctors ?? 0) + (stats?.pendingFacilities ?? 0)
  const pendingPublications = stats?.pendingPublications ?? 0
  const reviewTotal = pendingTotal + pendingPublications
  const doctorApprovalRate = stats?.totalDoctors ? Math.round(((stats.totalDoctors - stats.pendingDoctors) / stats.totalDoctors) * 100) : 0

  const statCards = [
    { label: to('stat_users'), value: stats?.totalUsers ?? 0, icon: '👥', clr: '#6366f1', sub: `${stats?.totalClients ?? 0} ${to('stat_patients')}`, href: '/owner/users' },
    { label: to('stat_doctors'), value: stats?.totalDoctors ?? 0, icon: '👨‍⚕️', clr: '#10b981', sub: `${stats?.pendingDoctors ?? 0} ${to('stat_pending')}`, href: '/admin/doctors' },
    { label: to('stat_facilities'), value: stats?.totalFacilities ?? 0, icon: '🏥', clr: '#3b82f6', sub: `${stats?.pendingFacilities ?? 0} ${to('stat_pending')}`, href: '/admin/facilities' },
    { label: to('stat_appointments'), value: stats?.totalAppointments ?? 0, icon: '📅', clr: '#f59e0b', sub: `${completionRate}% ${to('stat_completed_pct')}`, href: null },
    { label: to('stat_completed'), value: stats?.completedAppointments ?? 0, icon: '✅', clr: '#14b8a6', sub: to('stat_successful'), href: null },
    { label: to('stat_reviews'), value: stats?.totalReviews ?? 0, icon: '⭐', clr: '#f97316', sub: to('stat_rating'), href: null },
  ]

  const quickActions = [
    { href: '/owner/finance', icon: '💰', label: to('qa_finance'), desc: to('qa_finance_desc'), clr: '#10b981' },
    { href: '/owner/audit-logs', icon: '📜', label: to('qa_audit'), desc: to('qa_audit_desc'), clr: '#818cf8' },
    { href: '/owner/settings', icon: '⚙️', label: to('qa_settings'), desc: to('qa_settings_desc'), clr: '#a78bfa' },
    { href: '/owner/users', icon: '👥', label: to('qa_users'), desc: `${stats?.totalUsers ?? 0} · ${stats?.totalClients ?? 0} ${to('stat_patients')}`, clr: '#6366f1' },
    { href: '/owner/assign-admin', icon: '🛡️', label: to('qa_admins'), desc: to('qa_admins_desc'), clr: '#60a5fa' },
    { href: '/owner/account-actions', icon: '⚖️', label: to('qa_accounts'), desc: to('qa_accounts_desc'), clr: '#ef4444' },
    { href: '/owner/withdrawals', icon: '💸', label: to('qa_withdrawals'), desc: finance?.pendingWithdrawalsCount ? `${finance.pendingWithdrawalsCount} ${to('stat_pending')}` : to('qa_withdrawals_desc'), clr: '#34d399' },
    { href: '/owner/patient-refunds', icon: '↩️', label: to('qa_refunds'), desc: finance?.pendingRefundsCount ? `${finance.pendingRefundsCount} ${to('stat_pending')}` : to('qa_refunds_desc'), clr: '#38bdf8' },
    { href: '/owner/moderation', icon: '🔎', label: to('qa_moderation'), desc: to('qa_moderation_desc'), clr: '#f43f5e' },
    { href: '/owner/ads', icon: '📢', label: to('qa_ads'), desc: to('qa_ads_desc'), clr: '#fbbf24' },
    { href: '/owner/premio-settings', icon: '💎', label: to('qa_premio'), desc: to('qa_premio_desc'), clr: '#c084fc' },
    { href: '/owner/give-premio', icon: '🎁', label: to('qa_give_premio'), desc: to('qa_give_premio_desc'), clr: '#2dd4bf' },
    { href: '/owner/risk-config', icon: '⚡', label: to('qa_risk'), desc: to('qa_risk_desc'), clr: '#f59e0b' },
    { href: '/admin/verification-v2', icon: '🔍', label: to('qa_verify'), desc: `${pendingTotal} ${to('stat_pending')}`, clr: '#f87171' },
    { href: '/admin/publications', icon: '📝', label: to('qa_publications'), desc: pendingPublications > 0 ? `${pendingPublications} ${to('stat_pending')}` : to('qa_publications_desc'), clr: '#fb923c' },
    { href: '/dashboard/support', icon: '🎫', label: to('qa_support'), desc: to('qa_support_desc'), clr: '#22d3ee' },
    { href: '/dashboard/client/appointments', icon: '🩺', label: to('qa_my_care'), desc: to('qa_my_care_desc'), clr: '#14b8a6' },
  ]

  return (
    <div className="min-h-screen bg-background" dir={dir}>
      <Navbar locale={locale} />
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8">
        <div className="flex flex-wrap items-center justify-between gap-4 mb-8">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl flex items-center justify-center text-2xl bg-primary/15 border border-primary/25">👑</div>
            <div>
              <h1 className="text-2xl font-bold text-white">{to('title')}</h1>
              <p className="text-slate-400 text-sm">{session?.user?.email ?? session?.user?.piUsername}</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <button type="button" onClick={() => void handleEnterPreview('DOCTOR')} disabled={enteringPreview !== null}
              className="px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold bg-emerald-600 hover:bg-emerald-500 text-white transition-all disabled:opacity-50">
              {enteringPreview === 'DOCTOR' ? to('switching') : to('preview_doctor')}
            </button>
            <button type="button" onClick={() => void handleEnterPreview('FACILITY')} disabled={enteringPreview !== null}
              className="px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold bg-indigo-600 hover:bg-indigo-500 text-white transition-all disabled:opacity-50">
              {enteringPreview === 'FACILITY' ? to('switching') : to('preview_facility')}
            </button>
            <div className="hidden sm:flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-mono bg-primary/10 border border-primary/20 text-accent">
              <span className="w-2 h-2 rounded-full bg-accent animate-pulse inline-block" />
              {time.toLocaleTimeString(dateLocale, { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
            </div>
          </div>
        </div>

        {previewErr && <div className="mb-4 px-4 py-3 rounded-xl bg-red-500/10 border border-red-500/25 text-red-300 text-sm">{previewErr}</div>}

        {statsError && (
          <div className="mb-4 px-4 py-3 rounded-xl bg-red-500/10 border border-red-500/25 flex flex-wrap items-center justify-between gap-3">
            <p className="text-red-300 text-sm">{to('stats_error')}</p>
            <button
              type="button"
              onClick={() => void loadDashboardData()}
              className="px-3 py-1.5 rounded-lg text-xs font-medium bg-red-500/20 hover:bg-red-500/30 text-red-200 transition-colors"
            >
              {to('retry')}
            </button>
          </div>
        )}

        <div className="rounded-2xl p-5 mb-6 bg-gradient-to-r from-emerald-500/10 via-teal-500/5 to-indigo-500/10 border border-emerald-500/25">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div className="flex items-center gap-2"><span className="text-xl">💎</span><h2 className="text-white font-semibold text-sm sm:text-base">{to('treasury_title')}</h2></div>
            <Link href="/owner/finance" className="text-xs px-3 py-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/30 text-emerald-300 transition-all">
              {to('treasury_details')} →
            </Link>
          </div>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-xl p-3.5 bg-white/[0.04] border border-white/[0.08]">
              <p className="text-xs text-slate-400">{to('treasury_net_revenue')}</p>
              <p className="text-xl font-bold text-emerald-400 mt-1" dir="ltr">{(finance?.totalPlatformRevenue ?? stats?.platformRevenue ?? 0).toFixed(4)} π</p>
              <p className="text-[11px] text-slate-500 mt-0.5">{to('treasury_fee_rate')}: {(((finance?.platformFeeRate ?? 0.05)) * 100).toFixed(1)}%</p>
            </div>
            <div className="rounded-xl p-3.5 bg-white/[0.04] border border-white/[0.08]">
              <p className="text-xs text-slate-400">{to('treasury_gross')}</p>
              <p className="text-xl font-bold text-white mt-1" dir="ltr">{(finance?.grossVolumePi ?? 0).toFixed(4)} π</p>
              <p className="text-[11px] text-slate-500 mt-0.5">{to('treasury_escrow')}: {(finance?.escrowPendingPi ?? 0).toFixed(4)} π</p>
            </div>
            <div className="rounded-xl p-3.5 bg-white/[0.04] border border-white/[0.08]">
              <p className="text-xs text-slate-400">{to('treasury_doctor_payable')}</p>
              <p className="text-xl font-bold text-amber-300 mt-1" dir="ltr">{(finance?.doctorPayableBalancePi ?? 0).toFixed(4)} π</p>
              <p className="text-[11px] text-slate-500 mt-0.5">{finance?.pendingWithdrawalsCount ?? 0} {to('treasury_withdrawals_pending')}</p>
            </div>
            <div className="rounded-xl p-3.5 bg-white/[0.04] border border-white/[0.08]">
              <p className="text-xs text-slate-400">{to('treasury_pending_payouts')}</p>
              <p className="text-xl font-bold text-sky-300 mt-1" dir="ltr">{((finance?.pendingWithdrawalsPi ?? 0) + (finance?.pendingRefundsPi ?? 0)).toFixed(4)} π</p>
              <p className="text-[11px] text-slate-500 mt-0.5">{finance?.pendingRefundsCount ?? 0} {to('treasury_refunds_pending')}</p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 mb-6">
          {statCards.map((c) => {
            const inner = (<><div className="text-2xl mb-3">{c.icon}</div><p className="text-2xl font-bold text-white tabular-nums" dir="ltr">{c.value.toLocaleString('en-US')}</p><p className="text-xs font-semibold mt-0.5 mb-1" style={{ color: c.clr }}>{c.label}</p><p className="text-xs text-slate-500">{c.sub}</p></>)
            const cls = `rounded-2xl p-4 transition-all hover:scale-[1.02] ${c.href ? 'cursor-pointer' : 'cursor-default'}`
            const style = { background: `${c.clr}12`, border: `1px solid ${c.clr}28` }
            return c.href ? <Link key={c.label} href={c.href} className={cls} style={style}>{inner}</Link> : <div key={c.label} className={cls} style={style}>{inner}</div>
          })}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
          {[
            { label: to('rate_completion'), pct: completionRate, clr: '#10b981', sub: `${stats?.completedAppointments ?? 0} / ${stats?.totalAppointments ?? 0}` },
            { label: to('rate_doctors'), pct: doctorApprovalRate, clr: '#6366f1', sub: `${(stats?.totalDoctors ?? 0) - (stats?.pendingDoctors ?? 0)} ${to('approved_label')}` },
            { label: to('rate_activity'), pct: Math.min(100, (stats?.totalAppointments ?? 0) / 5), clr: '#f59e0b', sub: to('based_on_apts') },
          ].map((bar) => (
            <div key={bar.label} className="rounded-2xl p-5 mpi-card">
              <div className="flex justify-between items-baseline mb-2"><p className="text-slate-400 text-xs">{bar.label}</p><p className="text-white font-bold text-lg">{Math.round(bar.pct)}%</p></div>
              <div className="h-2 rounded-full mb-2 bg-white/10"><div className="h-full rounded-full transition-all duration-1000" style={{ width: `${Math.round(bar.pct)}%`, background: `linear-gradient(90deg,${bar.clr},${bar.clr}88)` }} /></div>
              <p className="text-slate-500 text-xs">{bar.sub}</p>
            </div>
          ))}
        </div>

        {reviewTotal > 0 && (
          <div className="rounded-2xl p-4 mb-6 flex flex-wrap items-center justify-between gap-3 bg-warning/10 border border-warning/20">
            <div className="flex items-center gap-3">
              <span className="text-2xl">⚠️</span>
              <div>
                <p className="text-amber-300 font-medium text-sm">{to('pending_alert', { count: reviewTotal })}</p>
                <p className="text-amber-400/70 text-xs">{stats?.pendingDoctors} {to('stat_doctors')} · {stats?.pendingFacilities} {to('stat_facilities')}{pendingPublications > 0 ? ` · ${pendingPublications} ${to('qa_publications')}` : ''}</p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {pendingPublications > 0 && <Link href="/admin/publications" className="px-4 py-2 rounded-xl text-sm font-medium bg-orange-500/20 text-orange-300 border border-orange-500/30">{to('qa_publications')}</Link>}
              {pendingTotal > 0 && <Link href="/dashboard/admin/pending" className="px-4 py-2 rounded-xl text-sm font-medium bg-warning/25 text-warning border border-warning/30">{to('pending_requests_btn')}</Link>}
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2">
            <h2 className="text-white font-semibold mb-4 flex items-center gap-2 text-sm"><span className="w-1 h-4 rounded-full bg-primary inline-block" />{to('quick_actions')}</h2>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {quickActions.map((a) => (
                <Link key={a.href} href={a.href} className="rounded-2xl p-4 flex flex-col gap-3 transition-all hover:scale-[1.03] group mpi-card">
                  <div className="w-10 h-10 rounded-xl flex items-center justify-center text-lg" style={{ background: `${a.clr}15`, border: `1px solid ${a.clr}30` }}>{a.icon}</div>
                  <div><p className="text-white text-sm font-medium group-hover:text-accent transition-colors">{a.label}</p><p className="text-slate-500 text-xs mt-0.5">{a.desc}</p></div>
                </Link>
              ))}
            </div>
          </div>
          <div>
            <h2 className="text-white font-semibold mb-4 flex items-center gap-2 text-sm"><span className="w-1 h-4 rounded-full bg-primary inline-block" />{to('system_management')}</h2>
            <div className="rounded-2xl overflow-hidden mpi-card">
              {[
                { href: '/owner/finance', icon: '💰', label: to('qa_finance'), badge: 0 },
                { href: '/owner/audit-logs', icon: '📜', label: to('qa_audit'), badge: 0 },
                { href: '/owner/settings', icon: '⚙️', label: to('qa_settings'), badge: 0 },
                { href: '/admin/verification-v2', icon: '🔍', label: to('qa_verify'), badge: stats?.pendingDoctors ?? 0 },
                { href: '/admin/suspicious-documents', icon: '🔬', label: to('suspicious_docs'), badge: 0 },
                { href: '/admin/fraud-events', icon: '🚨', label: to('fraud_events'), badge: 0 },
                { href: '/admin/intelligence', icon: '🔭', label: 'Fraud Intelligence', badge: 0 },
                { href: '/admin', icon: '🛡️', label: to('admin_hub'), badge: 0 },
              ].map((item, i) => (
                <Link key={item.href} href={item.href} className={`flex items-center justify-between px-4 py-3 hover:bg-white/5 transition-all group ${i > 0 ? 'border-t border-white/5' : ''}`}>
                  <div className="flex items-center gap-2.5"><span className="text-base">{item.icon}</span><span className="text-slate-300 text-sm group-hover:text-white transition-colors">{item.label}</span></div>
                  <div className="flex items-center gap-2">{item.badge > 0 && <span className="text-xs px-2 py-0.5 rounded-full bg-warning/20 text-warning">{item.badge}</span>}<span className="text-slate-600 group-hover:text-slate-400 text-xs">←</span></div>
                </Link>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
