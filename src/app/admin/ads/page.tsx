'use client'

import { useCallback, useEffect, useState } from 'react'
import { useSession } from 'next-auth/react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import Navbar from '@/components/common/Navbar'
import AdMediaDisplay from '@/components/ads/AdMediaDisplay'
import { useAppLocale } from '@/hooks/useAppLocale'

interface AdRow {
  id: string
  title: string
  description?: string | null
  linkUrl: string
  advertiserName: string
  advertiserEmail?: string | null
  advertiserPhone?: string | null
  imageUrl?: string | null
  bannerTheme?: string | null
  placement?: string | null
  boostTier?: string | null
  priorityWeight?: number | null
  impressionCount?: number | null
  status: string
  pricePi?: number | null
  durationDays?: number | null
  adPlan?: string | null
  paidAt?: string | null
  clickCount: number
  createdAt: string
  rejectionReason?: string | null
  refundStatus?: string | null
  refundAmount?: number | null
  refundFailureReason?: string | null
}

const STATUS_COLORS: Record<string, string> = {
  PENDING_PAYMENT: 'bg-slate-500/15 text-slate-300 border-slate-500/30',
  PENDING_REVIEW: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  ACTIVE: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  PAUSED: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
  EXPIRED: 'bg-slate-500/15 text-slate-400 border-slate-500/30',
  REJECTED: 'bg-red-500/15 text-red-400 border-red-500/30',
}

export default function AdminAdsPage() {
  const { data: session, status } = useSession()
  const router = useRouter()
  const { locale, dir, dateLocale } = useAppLocale()
  const t = useTranslations('adminPanel.ads')

  const [ads, setAds] = useState<AdRow[]>([])
  const [filter, setFilter] = useState<'PENDING_REVIEW' | 'ACTIVE' | 'PAUSED' | 'REJECTED' | 'ALL'>('PENDING_REVIEW')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [msg, setMsg] = useState('')
  const [rejectId, setRejectId] = useState<string | null>(null)
  const [rejectReason, setRejectReason] = useState('')
  const [busyId, setBusyId] = useState<string | null>(null)

  const loadAds = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const res = await fetch('/api/admin/ads', { cache: 'no-store' })
      const json = await res.json()
      if (!res.ok || !json.success) {
        setError(json.error?.message ?? t('load_error'))
        setAds([])
        return
      }
      setAds(Array.isArray(json.data) ? json.data : [])
    } catch {
      setError(t('load_error'))
    } finally {
      setLoading(false)
    }
  }, [t])

  useEffect(() => {
    if (status === 'unauthenticated') {
      router.push('/login')
      return
    }
    if (session && !['ADMIN', 'OWNER'].includes(session.user.role)) {
      router.push('/unauthorized')
      return
    }
    if (session) void loadAds()
  }, [session, status, router, loadAds])

  async function reviewAd(
    id: string,
    action: 'approve' | 'reject' | 'pause' | 'resume' | 'retry_refund',
    extra?: { rejectionReason?: string },
  ) {
    setBusyId(id)
    setMsg('')
    try {
      const res = await fetch('/api/admin/ads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, action, ...extra }),
      })
      const json = await res.json()
      if (!res.ok || !json.success || json.data?.error) {
        setMsg(json.data?.message ?? json.error?.message ?? t('action_error'))
        return
      }
      setRejectId(null)
      setRejectReason('')
      const refundStatus = (json.data as { refundStatus?: string } | undefined)?.refundStatus
      const doneKey =
        action === 'approve'
          ? 'action_approve_done'
          : action === 'reject' || action === 'retry_refund'
            ? refundStatus === 'COMPLETED'
              ? 'action_reject_refunded_done'
              : refundStatus === 'PENDING'
                ? 'action_reject_refund_pending_done'
                : refundStatus === 'FAILED'
                  ? 'action_reject_refund_failed_done'
                  : 'action_reject_done'
            : action === 'resume'
              ? 'action_resume_done'
              : 'action_pause_done'
      setMsg(t(doneKey))
      void loadAds()
    } catch {
      setMsg(t('action_error'))
    } finally {
      setBusyId(null)
    }
  }

  const visible = ads.filter((a) => (filter === 'ALL' ? true : a.status === filter))

  return (
    <div className="min-h-screen bg-background" dir={dir}>
      <Navbar locale={locale} />
      <main className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-8 pb-24 md:pb-10 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <Link href="/admin" className="text-xs text-slate-400 hover:text-white inline-block mb-1">
              {dir === 'rtl' ? '→' : '←'} {t('back_to_admin')}
            </Link>
            <h1 className="text-2xl font-bold text-white">{t('title')}</h1>
            <p className="text-slate-400 text-sm mt-1">{t('subtitle')}</p>
          </div>
          {session?.user?.role === 'OWNER' && (
            <Link
              href="/owner/ads"
              className="px-4 py-2 rounded-xl text-xs font-medium bg-amber-500/15 border border-amber-500/30 text-amber-300 hover:bg-amber-500/25"
            >
              {t('owner_pricing_link')}
            </Link>
          )}
        </div>

        <div className="flex flex-wrap gap-2">
          {(['PENDING_REVIEW', 'ACTIVE', 'PAUSED', 'REJECTED', 'ALL'] as const).map((key) => {
            const count = key === 'ALL' ? ads.length : ads.filter((a) => a.status === key).length
            return (
              <button
                key={key}
                type="button"
                onClick={() => setFilter(key)}
                className={`px-3.5 py-2 rounded-xl text-xs font-medium border transition-colors ${
                  filter === key
                    ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300'
                    : 'bg-white/[0.03] border-white/[0.08] text-slate-300 hover:bg-white/[0.06]'
                }`}
              >
                {t(`status_${key.toLowerCase()}`)} ({count})
              </button>
            )
          })}
        </div>

        {msg && (
          <div className="px-4 py-3 rounded-xl bg-white/[0.04] border border-white/10 text-sm text-slate-100">
            {msg}
          </div>
        )}

        {error ? (
          <div className="p-6 rounded-2xl bg-red-500/10 border border-red-500/25 text-red-300 text-sm">
            {error}
          </div>
        ) : loading ? (
          <div className="flex justify-center py-20">
            <div className="animate-spin w-8 h-8 border-2 border-emerald-500 border-t-transparent rounded-full" />
          </div>
        ) : visible.length === 0 ? (
          <div className="text-center py-20 bg-white/[0.03] border border-white/[0.08] rounded-2xl">
            <p className="text-slate-400 text-sm">{t('empty')}</p>
          </div>
        ) : (
          <div className="space-y-4">
            {visible.map((ad) => {
              const impressions = ad.impressionCount ?? 0
              const ctr = impressions > 0 ? ((ad.clickCount / impressions) * 100).toFixed(1) : '0.0'
              const hasMedia = Boolean(ad.imageUrl)
              return (
                <div
                  key={ad.id}
                  className="bg-white/[0.03] border border-white/[0.08] rounded-2xl p-5 space-y-4"
                >
                  <div className="flex flex-col md:flex-row gap-5 items-start">
                    {hasMedia && (
                      <div className="w-full md:w-56 shrink-0 rounded-xl overflow-hidden border border-white/10">
                        <AdMediaDisplay
                          title={ad.title}
                          imageUrl={ad.imageUrl}
                          aspectClassName="aspect-[16/9]"
                        />
                      </div>
                    )}

                    <div className="space-y-2 flex-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`px-2.5 py-0.5 rounded-full border text-xs font-medium ${STATUS_COLORS[ad.status] ?? STATUS_COLORS.PENDING_PAYMENT}`}
                        >
                          {t(`status_${ad.status.toLowerCase()}`)}
                        </span>
                        {ad.placement && (
                          <span className="px-2 py-0.5 rounded-full border border-sky-500/30 bg-sky-500/10 text-sky-300 text-[11px]">
                            {ad.placement}
                          </span>
                        )}
                        {ad.boostTier && ad.boostTier !== 'STANDARD' && (
                          <span className="px-2 py-0.5 rounded-full border border-violet-500/30 bg-violet-500/10 text-violet-300 text-[11px]">
                            {ad.boostTier} · W{ad.priorityWeight ?? 100}
                          </span>
                        )}
                        {ad.pricePi != null && (
                          <span className="text-xs text-amber-300 font-mono">
                            {ad.pricePi} π · {ad.durationDays ?? 30}d
                          </span>
                        )}
                        {ad.paidAt && (
                          <span className="text-xs text-emerald-400">✓ {t('paid')}</span>
                        )}
                      </div>

                      <h3 className="text-white font-semibold text-base">{ad.title}</h3>
                      {ad.description && <p className="text-slate-300 text-sm">{ad.description}</p>}

                      <div className="flex flex-wrap gap-4 text-xs text-slate-400 pt-1 tabular-nums">
                        <span>{ad.advertiserName}</span>
                        {ad.advertiserEmail && <span>{ad.advertiserEmail}</span>}
                        <span>{t('impressions_count', { count: impressions })}</span>
                        <span>{t('clicks_count', { count: ad.clickCount })}</span>
                        <span>CTR {ctr}%</span>
                        <span>{new Date(ad.createdAt).toLocaleDateString(dateLocale)}</span>
                      </div>

                      <a
                        href={ad.linkUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="text-xs text-sky-400 hover:underline break-all inline-block"
                      >
                        {ad.linkUrl}
                      </a>
                      {ad.rejectionReason && (
                        <p className="text-xs text-red-400">{ad.rejectionReason}</p>
                      )}
                      {ad.status === 'REJECTED' && (
                        <p className={`text-xs ${ad.refundStatus === 'FAILED' ? 'text-red-400' : ad.refundStatus === 'COMPLETED' ? 'text-emerald-400' : 'text-amber-300'}`}>
                          {ad.refundStatus === 'COMPLETED'
                            ? `↩️ ${t('refund_completed')}${ad.refundAmount != null ? ` · ${ad.refundAmount} π` : ''}`
                            : ad.refundStatus === 'PENDING'
                              ? `💸 ${t('refund_pending')}${ad.refundAmount != null ? ` · ${ad.refundAmount} π` : ''}`
                              : ad.refundStatus === 'FAILED'
                                ? `⚠️ ${t('refund_failed')}${ad.refundAmount != null ? ` · ${ad.refundAmount} π` : ''}`
                                : t('refund_none')}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap gap-2 shrink-0">
                      {ad.status === 'PENDING_REVIEW' && (
                        <>
                          <button
                            type="button"
                            disabled={busyId === ad.id}
                            onClick={() => void reviewAd(ad.id, 'approve')}
                            className="px-3.5 py-2 rounded-xl text-xs font-medium bg-emerald-500/20 border border-emerald-500/35 text-emerald-300 hover:bg-emerald-500/30 disabled:opacity-50"
                          >
                            {t('approve')}
                          </button>
                          <button
                            type="button"
                            disabled={busyId === ad.id}
                            onClick={() => setRejectId(rejectId === ad.id ? null : ad.id)}
                            className="px-3.5 py-2 rounded-xl text-xs font-medium bg-red-500/15 border border-red-500/30 text-red-400 hover:bg-red-500/25 disabled:opacity-50"
                          >
                            {t('reject')}
                          </button>
                        </>
                      )}
                      {ad.status === 'REJECTED' && ad.refundStatus === 'PENDING' && (
                        <>
                          <Link href="/admin/patient-refunds" className="px-3.5 py-2 rounded-xl text-xs font-medium bg-emerald-500/15 border border-emerald-500/30 text-emerald-300">
                            {t('complete_refund')}
                          </Link>
                          <button type="button" disabled={busyId === ad.id} onClick={() => void reviewAd(ad.id, 'retry_refund')} className="px-3.5 py-2 rounded-xl text-xs font-medium bg-amber-500/15 border border-amber-500/30 text-amber-300 disabled:opacity-50">
                            {t('retry_refund')}
                          </button>
                        </>
                      )}
                      {ad.status === 'REJECTED' && (ad.refundStatus === 'FAILED' || (ad.refundStatus === 'NONE' && ad.paidAt)) && (
                        <button
                          type="button"
                          disabled={busyId === ad.id}
                          onClick={() => void reviewAd(ad.id, 'retry_refund')}
                          className="px-3.5 py-2 rounded-xl text-xs font-medium bg-amber-500/15 border border-amber-500/30 text-amber-300 hover:bg-amber-500/25 disabled:opacity-50"
                        >
                          {t('retry_refund')}
                        </button>
                      )}
                      {ad.status === 'ACTIVE' && (
                        <button
                          type="button"
                          disabled={busyId === ad.id}
                          onClick={() => void reviewAd(ad.id, 'pause')}
                          className="px-3.5 py-2 rounded-xl text-xs font-medium bg-sky-500/15 border border-sky-500/30 text-sky-300 hover:bg-sky-500/25 disabled:opacity-50"
                        >
                          {t('pause')}
                        </button>
                      )}
                      {ad.status === 'PAUSED' && (
                        <button
                          type="button"
                          disabled={busyId === ad.id}
                          onClick={() => void reviewAd(ad.id, 'resume')}
                          className="px-3.5 py-2 rounded-xl text-xs font-medium bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 hover:bg-emerald-500/25 disabled:opacity-50"
                        >
                          {t('resume')}
                        </button>
                      )}
                    </div>
                  </div>

                  {rejectId === ad.id && (
                    <div className="pt-2 space-y-2 border-t border-white/[0.06]">
                      <textarea
                        rows={2}
                        value={rejectReason}
                        onChange={(e) => setRejectReason(e.target.value)}
                        placeholder={t('reject_placeholder')}
                        className="w-full rounded-xl bg-white/[0.04] border border-red-500/30 px-3 py-2 text-sm text-white placeholder-slate-500"
                      />
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={busyId === ad.id || rejectReason.trim().length < 5}
                          onClick={() => void reviewAd(ad.id, 'reject', { rejectionReason: rejectReason })}
                          className="px-4 py-2 rounded-xl text-xs font-medium bg-red-500/20 border border-red-500/35 text-red-300 disabled:opacity-50"
                        >
                          {t('confirm_reject')}
                        </button>
                        <button
                          type="button"
                          onClick={() => setRejectId(null)}
                          className="px-4 py-2 rounded-xl text-xs text-slate-400 hover:text-white"
                        >
                          {t('cancel')}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </main>
    </div>
  )
}
