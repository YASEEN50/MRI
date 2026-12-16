'use client'

import { useCallback, useEffect, useState } from 'react'
import { useSession } from 'next-auth/react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import Navbar from '@/components/common/Navbar'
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
  status: string
  pricePi?: number | null
  durationDays?: number | null
  adPlan?: string | null
  paidAt?: string | null
  clickCount: number
  createdAt: string
  rejectionReason?: string | null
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
    action: 'approve' | 'reject' | 'pause',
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
      setMsg(t(`action_${action}_done`))
      await loadAds()
    } catch {
      setMsg(t('action_error'))
    } finally {
      setBusyId(null)
    }
  }

  const visible = filter === 'ALL' ? ads : ads.filter((a) => a.status === filter)

  return (
    <div className="min-h-screen bg-slate-950" dir={dir}>
      <Navbar locale={locale} />
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-10">
        <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
          <div>
            <Link href="/admin" className="text-slate-400 hover:text-white text-sm mb-2 inline-block">
              ← {t('back_to_admin')}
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

        <div className="flex flex-wrap gap-2 mb-6">
          {(['PENDING_REVIEW', 'ACTIVE', 'PAUSED', 'REJECTED', 'ALL'] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setFilter(st)}
              className={`px-3.5 py-2 rounded-xl text-xs font-medium border transition-all ${
                filter === st
                  ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300'
                  : 'bg-white/5 border-white/10 text-slate-400 hover:text-white'
              }`}
            >
              {t(`status_${st.toLowerCase()}`)} (
              {st === 'ALL' ? ads.length : ads.filter((a) => a.status === st).length})
            </button>
          ))}
        </div>

        {msg && (
          <div className="mb-5 px-4 py-3 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-emerald-300 text-sm">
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
            <div className="text-4xl mb-3">📢</div>
            <p className="text-slate-400 text-sm">{t('empty')}</p>
          </div>
        ) : (
          <div className="space-y-4">
            {visible.map((ad) => (
              <div
                key={ad.id}
                className="bg-white/[0.03] border border-white/[0.08] rounded-2xl p-5 space-y-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="space-y-1.5 flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`px-2.5 py-0.5 rounded-full border text-xs font-medium ${STATUS_COLORS[ad.status] ?? STATUS_COLORS.PENDING_PAYMENT}`}
                      >
                        {t(`status_${ad.status.toLowerCase()}`)}
                      </span>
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
                    <div className="flex flex-wrap gap-4 text-xs text-slate-400 pt-1">
                      <span>👤 {ad.advertiserName}</span>
                      {ad.advertiserEmail && <span>📧 {ad.advertiserEmail}</span>}
                      <span>🖱️ {ad.clickCount}</span>
                      <span>📅 {new Date(ad.createdAt).toLocaleDateString(dateLocale)}</span>
                    </div>
                    <a
                      href={ad.linkUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="text-xs text-sky-400 hover:underline break-all inline-block"
                    >
                      🔗 {ad.linkUrl}
                    </a>
                    {ad.rejectionReason && (
                      <p className="text-xs text-red-400">{ad.rejectionReason}</p>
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
                          ✅ {t('approve')}
                        </button>
                        <button
                          type="button"
                          disabled={busyId === ad.id}
                          onClick={() => setRejectId(rejectId === ad.id ? null : ad.id)}
                          className="px-3.5 py-2 rounded-xl text-xs font-medium bg-red-500/15 border border-red-500/30 text-red-400 hover:bg-red-500/25 disabled:opacity-50"
                        >
                          ❌ {t('reject')}
                        </button>
                      </>
                    )}
                    {ad.status === 'ACTIVE' && (
                      <button
                        type="button"
                        disabled={busyId === ad.id}
                        onClick={() => void reviewAd(ad.id, 'pause')}
                        className="px-3.5 py-2 rounded-xl text-xs font-medium bg-amber-500/15 border border-amber-500/30 text-amber-300 hover:bg-amber-500/25 disabled:opacity-50"
                      >
                        ⏸ {t('pause')}
                      </button>
                    )}
                  </div>
                </div>

                {rejectId === ad.id && (
                  <div className="p-4 rounded-xl bg-red-500/5 border border-red-500/20 space-y-3">
                    <textarea
                      rows={2}
                      value={rejectReason}
                      onChange={(e) => setRejectReason(e.target.value)}
                      placeholder={t('reject_placeholder')}
                      className="w-full bg-white/5 border border-white/10 rounded-xl px-3.5 py-2 text-white text-sm resize-none focus:outline-none focus:border-red-500/40"
                    />
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={busyId === ad.id || !rejectReason.trim()}
                        onClick={() =>
                          void reviewAd(ad.id, 'reject', { rejectionReason: rejectReason.trim() })
                        }
                        className="px-4 py-2 rounded-xl bg-red-500/20 border border-red-500/30 text-red-300 text-xs font-medium disabled:opacity-50"
                      >
                        {t('confirm_reject')}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setRejectId(null)
                          setRejectReason('')
                        }}
                        className="px-4 py-2 rounded-xl bg-white/5 border border-white/10 text-slate-400 text-xs"
                      >
                        {t('cancel')}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
