'use client'

import { useState, useEffect, useCallback } from 'react'
import { useSession } from 'next-auth/react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import OwnerSubpageLayout from '@/components/owner/OwnerSubpageLayout'
import AdMediaDisplay from '@/components/ads/AdMediaDisplay'

interface AdSettings {
  sidebarWeeklyPricePi: number
  sidebarMonthlyPricePi: number
  defaultDurationDays: number
  isAcceptingRequests: boolean
  topBannerMultiplier: number
  exploreFeedMultiplier: number
  boostMultiplier: number
  premiumBoostMultiplier: number
  topBannerRotationSec: number
  dailyEstimatedImpressions: number
}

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

const STATUS_KEYS = new Set(['PENDING_PAYMENT', 'PENDING_REVIEW', 'ACTIVE', 'PAUSED', 'EXPIRED', 'REJECTED'])

export default function OwnerAdsPage() {
  const { data: session, status } = useSession()
  const router = useRouter()
  const t = useTranslations('ownerAds')
  const [settings, setSettings] = useState<AdSettings>({
    sidebarWeeklyPricePi: 10,
    sidebarMonthlyPricePi: 25,
    defaultDurationDays: 30,
    isAcceptingRequests: true,
    topBannerMultiplier: 1.6,
    exploreFeedMultiplier: 1.25,
    boostMultiplier: 1.5,
    premiumBoostMultiplier: 2.2,
    topBannerRotationSec: 7,
    dailyEstimatedImpressions: 300,
  })
  const [ads, setAds] = useState<AdRow[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [msg, setMsg] = useState('')
  const [rejectId, setRejectId] = useState<string | null>(null)
  const [rejectReason, setRejectReason] = useState('')

  const loadAll = useCallback(async () => {
    setLoading(true)
    try {
      const [sRes, aRes] = await Promise.all([
        fetch('/api/owner/ad-settings'),
        fetch('/api/admin/ads'),
      ])
      const sData = await sRes.json()
      const aData = await aRes.json()
      if (sRes.ok && sData.success !== false && sData.data && !sData.data.error) {
        setSettings((prev) => ({ ...prev, ...sData.data }))
      }
      setAds(Array.isArray(aData.data) ? aData.data : [])
    } catch {} finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (status === 'unauthenticated') { router.push('/login'); return }
    if (status === 'authenticated' && session?.user?.role !== 'OWNER') {
      router.push('/unauthorized')
      return
    }
    if (status === 'authenticated') void loadAll()
  }, [status, session, router, loadAll])

  async function saveSettings() {
    setSaving(true)
    setMsg('')
    try {
      const res = await fetch('/api/owner/ad-settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(settings),
      })
      const data = await res.json()
      setMsg(!res.ok || data.success === false || data.data?.error ? t('saveFailed') : t('saveSuccess'))
    } catch {
      setMsg(t('connectionError'))
    } finally {
      setSaving(false)
    }
  }

  async function reviewAd(
    id: string,
    action: 'approve' | 'reject' | 'pause' | 'resume' | 'retry_refund',
    extra?: { rejectionReason?: string },
  ) {
    // Preserve each ad's actual paid durationDays & pricePi on approval
    const res = await fetch('/api/admin/ads', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, action, ...extra }),
    })
    const data = await res.json()
    if (!res.ok || data.success === false || data.data?.error) {
      setMsg(data.error?.message ?? data.data?.message ?? t('operationFailed'))
      return
    }
    setRejectId(null)
    setRejectReason('')
    const refundStatus = (data.data as { refundStatus?: string } | undefined)?.refundStatus
    setMsg(
      action === 'approve'
        ? t('approvedMsg')
        : action === 'reject' || action === 'retry_refund'
          ? refundStatus === 'COMPLETED'
            ? t('rejectedRefundedMsg')
            : refundStatus === 'PENDING'
              ? t('rejectedRefundPendingMsg')
              : refundStatus === 'FAILED'
                ? t('rejectedRefundFailedMsg')
                : t('rejectedMsg')
          : action === 'resume'
            ? t('approvedMsg')
            : t('pausedMsg'),
    )
    void loadAll()
  }

  const pending = ads.filter((a) => a.status === 'PENDING_REVIEW' && a.paidAt)
  const unpaid = ads.filter((a) => a.status === 'PENDING_PAYMENT')
  const active = ads.filter((a) => a.status === 'ACTIVE')
  const rejected = ads.filter((a) => a.status === 'REJECTED')

  if (loading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div className="animate-spin w-8 h-8 border-2 border-primary border-t-transparent rounded-full" />
      </div>
    )
  }

  return (
    <OwnerSubpageLayout
      title={t('title')}
      subtitle={t('subtitle')}
      maxWidth="4xl"
    >
      {msg && (
        <div className="mb-4 px-4 py-3 rounded-xl text-sm bg-white/5 border border-white/10 text-slate-200">
          {msg}
        </div>
      )}

      {/* Pricing & Placement Multipliers */}
      <div className="mpi-card p-6 mb-6 space-y-5">
        <h2 className="text-lg font-bold text-white">{t('pricingTitle')}</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <label className="block">
            <span className="text-slate-400 text-xs mb-1 block">{t('weeklyPriceLabel')}</span>
            <input
              type="number"
              min={0}
              step="0.01"
              value={settings.sidebarWeeklyPricePi}
              onChange={(e) => setSettings((s) => ({ ...s, sidebarWeeklyPricePi: parseFloat(e.target.value) || 0 }))}
              className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-white text-sm"
            />
          </label>
          <label className="block">
            <span className="text-slate-400 text-xs mb-1 block">{t('monthlyPriceLabel')}</span>
            <input
              type="number"
              min={0}
              step="0.01"
              value={settings.sidebarMonthlyPricePi}
              onChange={(e) => setSettings((s) => ({ ...s, sidebarMonthlyPricePi: parseFloat(e.target.value) || 0 }))}
              className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-white text-sm"
            />
          </label>
          <label className="block">
            <span className="text-slate-400 text-xs mb-1 block">{t('defaultDurationLabel')}</span>
            <input
              type="number"
              min={1}
              max={365}
              value={settings.defaultDurationDays}
              onChange={(e) => setSettings((s) => ({ ...s, defaultDurationDays: parseInt(e.target.value, 10) || 30 }))}
              className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-white text-sm"
            />
          </label>

          <label className="block">
            <span className="text-slate-400 text-xs mb-1 block">{t('topBannerMultLabel')}</span>
            <input
              type="number"
              min={0.5}
              max={10}
              step="0.05"
              value={settings.topBannerMultiplier}
              onChange={(e) => setSettings((s) => ({ ...s, topBannerMultiplier: parseFloat(e.target.value) || 1.6 }))}
              className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-white text-sm"
            />
          </label>
          <label className="block">
            <span className="text-slate-400 text-xs mb-1 block">{t('exploreFeedMultLabel')}</span>
            <input
              type="number"
              min={0.5}
              max={10}
              step="0.05"
              value={settings.exploreFeedMultiplier}
              onChange={(e) => setSettings((s) => ({ ...s, exploreFeedMultiplier: parseFloat(e.target.value) || 1.25 }))}
              className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-white text-sm"
            />
          </label>
          <label className="block">
            <span className="text-slate-400 text-xs mb-1 block">{t('boostMultLabel')}</span>
            <input
              type="number"
              min={1}
              max={10}
              step="0.05"
              value={settings.boostMultiplier}
              onChange={(e) => setSettings((s) => ({ ...s, boostMultiplier: parseFloat(e.target.value) || 1.5 }))}
              className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-white text-sm"
            />
          </label>

          <label className="block">
            <span className="text-slate-400 text-xs mb-1 block">{t('premiumBoostMultLabel')}</span>
            <input
              type="number"
              min={1}
              max={15}
              step="0.05"
              value={settings.premiumBoostMultiplier}
              onChange={(e) => setSettings((s) => ({ ...s, premiumBoostMultiplier: parseFloat(e.target.value) || 2.2 }))}
              className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-white text-sm"
            />
          </label>
          <label className="block">
            <span className="text-slate-400 text-xs mb-1 block">{t('rotationSecLabel')}</span>
            <input
              type="number"
              min={4}
              max={30}
              value={settings.topBannerRotationSec}
              onChange={(e) => setSettings((s) => ({ ...s, topBannerRotationSec: parseInt(e.target.value, 10) || 7 }))}
              className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-white text-sm"
            />
          </label>
          <label className="block">
            <span className="text-slate-400 text-xs mb-1 block">{t('dailyImpressionsLabel')}</span>
            <input
              type="number"
              min={50}
              max={1000000}
              value={settings.dailyEstimatedImpressions}
              onChange={(e) => setSettings((s) => ({ ...s, dailyEstimatedImpressions: parseInt(e.target.value, 10) || 300 }))}
              className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-white text-sm"
            />
          </label>
        </div>

        <label className="flex items-center gap-3">
          <input
            type="checkbox"
            checked={settings.isAcceptingRequests}
            onChange={(e) => setSettings((s) => ({ ...s, isAcceptingRequests: e.target.checked }))}
            className="w-4 h-4"
          />
          <span className="text-slate-300 text-sm">{t('acceptingRequestsLabel')}</span>
        </label>

        <button
          type="button"
          onClick={() => void saveSettings()}
          disabled={saving}
          className="px-6 py-2.5 rounded-xl bg-primary text-white text-sm font-medium disabled:opacity-50"
        >
          {saving ? t('saving') : t('savePricesBtn')}
        </button>
      </div>

      {/* Pending review */}
      <div className="mpi-card p-6 mb-6">
        <h2 className="text-lg font-bold text-white mb-4">
          {t('pendingTitle', { count: pending.length })}
        </h2>
        {pending.length === 0 ? (
          <p className="text-slate-500 text-sm">{t('noPending')}</p>
        ) : (
          <div className="space-y-4">
            {pending.map((ad) => (
              <div key={ad.id} className="p-4 rounded-xl bg-white/[0.03] border border-white/10 space-y-3">
                <div className="flex flex-col sm:flex-row gap-4">
                  {ad.imageUrl && (
                    <div className="w-full sm:w-48 shrink-0 rounded-xl overflow-hidden border border-white/10">
                      <AdMediaDisplay
                        title={ad.title}
                        imageUrl={ad.imageUrl}
                        aspectClassName="aspect-[16/9]"
                      />
                    </div>
                  )}
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-start justify-between gap-2 mb-2">
                      <div>
                        <p className="text-white font-semibold">{ad.title}</p>
                        <p className="text-slate-400 text-xs mt-1">{ad.advertiserName} · {ad.advertiserEmail}</p>
                        {ad.advertiserPhone && <p className="text-slate-500 text-xs">{ad.advertiserPhone}</p>}
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {ad.placement && (
                          <span className="text-[11px] px-2 py-0.5 rounded-full bg-sky-500/10 text-sky-300 border border-sky-500/25">
                            {ad.placement}
                          </span>
                        )}
                        <span className="text-amber-400 text-xs px-2 py-0.5 rounded-full bg-amber-500/10 border border-amber-500/20">
                          {STATUS_KEYS.has(ad.status) ? t(`status.${ad.status}`) : ad.status}
                        </span>
                      </div>
                    </div>
                    {ad.description && <p className="text-slate-400 text-sm mb-2">{ad.description}</p>}
                    <p className="text-slate-500 text-xs mb-2 break-all">{ad.linkUrl}</p>
                    <p className="text-slate-400 text-xs tabular-nums">
                      {ad.adPlan === 'WEEKLY' ? t('planWeekly') : t('planMonthly')} · {ad.pricePi ?? '—'} π · {t('daysLabel', { days: ad.durationDays ?? settings.defaultDurationDays })}
                      {ad.boostTier && ad.boostTier !== 'STANDARD' ? ` · ${ad.boostTier}` : ''}
                      {ad.paidAt && <span className="text-success ms-2"> {t('paidBadge')}</span>}
                    </p>
                  </div>
                </div>
                {rejectId === ad.id ? (
                  <div className="space-y-2 mt-2">
                    <textarea
                      value={rejectReason}
                      onChange={(e) => setRejectReason(e.target.value)}
                      rows={2}
                      placeholder={t('rejectPlaceholder')}
                      className="w-full bg-white/5 border border-red-500/20 rounded-xl px-3 py-2 text-white text-sm"
                    />
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => void reviewAd(ad.id, 'reject', { rejectionReason: rejectReason })}
                        disabled={rejectReason.trim().length < 5}
                        className="px-4 py-2 rounded-lg text-xs bg-red-500/20 text-red-400 border border-red-500/30 disabled:opacity-50"
                      >
                        {t('confirmRejectBtn')}
                      </button>
                      <button type="button" onClick={() => setRejectId(null)} className="px-4 py-2 rounded-lg text-xs text-slate-400">
                        {t('cancelBtn')}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => void reviewAd(ad.id, 'approve')}
                      className="px-4 py-2 rounded-lg text-xs bg-success/20 text-success border border-success/30"
                    >
                      {t('approveBtn')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setRejectId(ad.id)}
                      className="px-4 py-2 rounded-lg text-xs bg-red-500/10 text-red-400 border border-red-500/20"
                    >
                      {t('rejectBtn')}
                    </button>
                    {ad.linkUrl && (
                      <a
                        href={ad.linkUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-4 py-2 rounded-lg text-xs text-slate-300 border border-white/10"
                      >
                        {t('previewLinkBtn')}
                      </a>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {rejected.length > 0 && (
        <div className="mpi-card p-6 mb-6">
          <h2 className="text-lg font-bold text-white mb-4">
            {t('rejectedTitle', { count: rejected.length })}
          </h2>
          <div className="space-y-4">
            {rejected.map((ad) => (
              <div key={ad.id} className="p-4 rounded-xl bg-white/[0.03] border border-white/10 space-y-2">
                <p className="text-white font-semibold">{ad.title}</p>
                <p className="text-slate-400 text-xs">{ad.advertiserName} · {ad.pricePi ?? '—'} π</p>
                {ad.rejectionReason && <p className="text-red-400 text-xs">{ad.rejectionReason}</p>}
                <p className={`text-xs ${ad.refundStatus === 'FAILED' ? 'text-red-400' : ad.refundStatus === 'COMPLETED' ? 'text-success' : 'text-amber-300'}`}>
                  {ad.refundStatus === 'COMPLETED'
                    ? `↩️ ${t('refundCompleted')}${ad.refundAmount != null ? ` · ${ad.refundAmount} π` : ''}`
                    : ad.refundStatus === 'PENDING'
                      ? `💸 ${t('refundPending')}${ad.refundAmount != null ? ` · ${ad.refundAmount} π` : ''}`
                      : ad.refundStatus === 'FAILED'
                        ? `⚠️ ${t('refundFailed')}${ad.refundAmount != null ? ` · ${ad.refundAmount} π` : ''}`
                        : t('refundNone')}
                </p>
                {ad.refundStatus === 'PENDING' && (
                  <div className="flex flex-wrap gap-2">
                    <Link href="/owner/patient-refunds" className="px-4 py-2 rounded-lg text-xs bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                      {t('completeRefundBtn')}
                    </Link>
                    <button type="button" onClick={() => void reviewAd(ad.id, 'retry_refund')} className="px-4 py-2 rounded-lg text-xs bg-amber-500/15 text-amber-300 border border-amber-500/30">
                      {t('retryRefundBtn')}
                    </button>
                  </div>
                )}
                {(ad.refundStatus === 'FAILED' || (ad.refundStatus === 'NONE' && ad.paidAt)) && (
                  <button
                    type="button"
                    onClick={() => void reviewAd(ad.id, 'retry_refund')}
                    className="px-4 py-2 rounded-lg text-xs bg-amber-500/15 text-amber-300 border border-amber-500/30"
                  >
                    {t('retryRefundBtn')}
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {unpaid.length > 0 && (
        <div className="mpi-card p-6 mb-6">
          <h2 className="text-lg font-bold text-white mb-2">
            {t('unpaidTitle', { count: unpaid.length })}
          </h2>
          <p className="text-slate-500 text-sm">
            {t('unpaidDesc')}
          </p>
        </div>
      )}

      {/* Active ads */}
      <div className="mpi-card p-6">
        <h2 className="text-lg font-bold text-white mb-4">{t('activeTitle', { count: active.length })}</h2>
        {active.length === 0 ? (
          <p className="text-slate-500 text-sm">{t('noActive')}</p>
        ) : (
          <div className="space-y-3">
            {active.map((ad) => {
              const impressions = ad.impressionCount ?? 0
              const ctr = impressions > 0 ? ((ad.clickCount / impressions) * 100).toFixed(1) : '0.0'
              return (
                <div key={ad.id} className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-xl bg-white/[0.02] border border-white/5">
                  <div className="flex items-center gap-3 min-w-0">
                    {ad.imageUrl && (
                      <div className="w-16 rounded-lg overflow-hidden shrink-0 border border-white/10">
                        <AdMediaDisplay
                          title={ad.title}
                          imageUrl={ad.imageUrl}
                          aspectClassName="aspect-[16/9]"
                        />
                      </div>
                    )}
                    <div className="min-w-0">
                      <p className="text-white text-sm font-medium truncate">{ad.title}</p>
                      <p className="text-slate-500 text-xs tabular-nums">
                        {ad.placement ?? 'HOME_SIDEBAR'} · {impressions} views · {t('clicksCount', { count: ad.clickCount })} · CTR {ctr}%
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void reviewAd(ad.id, 'pause')}
                    className="px-3 py-1.5 rounded-lg text-xs text-amber-400 border border-amber-500/30"
                  >
                    {t('pauseBtn')}
                  </button>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </OwnerSubpageLayout>
  )
}
