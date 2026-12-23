'use client'
import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'

interface MyAd {
  id: string; title: string; status: string; pricePi: number | null
  rejectionReason: string | null; refundStatus: string; refundAmount: number | null
  refundFailureReason: string | null; createdAt: string
}

export default function MyAdsStatus() {
  const t = useTranslations('myAds')
  const [ads, setAds] = useState<MyAd[]>([])
  useEffect(() => {
    fetch('/api/ads/mine').then((r) => r.json()).then((j) => {
      if (j.success && Array.isArray(j.data)) setAds(j.data)
    }).catch(() => {})
  }, [])
  if (!ads.length) return null
  return (
    <section className="mb-8 rounded-2xl border border-white/10 bg-white/[0.03] p-5">
      <h2 className="text-white font-bold text-lg mb-3">{t('title')}</h2>
      <div className="space-y-3">
        {ads.map((ad) => (
          <div key={ad.id} className="rounded-xl border border-white/[0.08] bg-white/[0.02] p-4">
            <div className="flex flex-wrap justify-between gap-2">
              <p className="text-white font-medium text-sm">{ad.title}</p>
              <p className="text-slate-300 text-xs">{t(`status.${ad.status}` as 'status.ACTIVE')}{ad.pricePi != null ? ` · ${ad.pricePi} π` : ''}</p>
            </div>
            {ad.rejectionReason && <p className="text-red-400 text-xs mt-1">{ad.rejectionReason}</p>}
            {ad.status === 'REJECTED' && (
              <p className={`text-xs mt-2 ${ad.refundStatus === 'COMPLETED' ? 'text-emerald-400' : ad.refundStatus === 'FAILED' ? 'text-red-400' : 'text-amber-300'}`}>
                {ad.refundStatus === 'COMPLETED'
                  ? t('refundCompleted', { amount: ad.refundAmount ?? ad.pricePi ?? 0 })
                  : ad.refundStatus === 'PENDING'
                    ? t('refundPending', { amount: ad.refundAmount ?? ad.pricePi ?? 0 })
                    : ad.refundStatus === 'FAILED'
                      ? t('refundFailed')
                      : t('refundNone')}
              </p>
            )}
          </div>
        ))}
      </div>
    </section>
  )
}
