'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { getBannerThemeClasses } from '@/lib/ads/media'
import AdMediaDisplay from '@/components/ads/AdMediaDisplay'
import AdImpressionTracker from '@/components/ads/AdImpressionTracker'
import type { TopAdBannerItem } from '@/components/ads/TopAdBanner'

const DISMISS_KEY = 'mri_dismissed_explore_ads_v1'

function loadDismissed(): string[] {
  try {
    const raw = window.sessionStorage.getItem(DISMISS_KEY)
    const parsed = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}

export default function ExploreFeedAdBanner({ ads }: { ads: TopAdBannerItem[] }) {
  const t = useTranslations('widgetsExtra')
  const [dismissedIds, setDismissedIds] = useState<string[]>([])
  const [mounted, setMounted] = useState(false)

  useEffect(() => {
    setDismissedIds(loadDismissed())
    setMounted(true)
  }, [])

  const ad = mounted ? ads.find((a) => !dismissedIds.includes(a.id)) : null
  if (!ad) return null

  const theme = getBannerThemeClasses(ad.bannerTheme)
  const hasMedia = Boolean(ad.videoUrl || ad.imageUrl)

  function handleDismiss() {
    if (!ad) return
    const next = [...dismissedIds, ad.id]
    setDismissedIds(next)
    try {
      window.sessionStorage.setItem(DISMISS_KEY, JSON.stringify(next.slice(-50)))
    } catch {
      // ignore
    }
  }

  return (
    <div
      className={`relative mpi-card overflow-hidden border ${theme.cardBorder} bg-gradient-to-br ${theme.bar} p-0 mb-6 animate-fade-in`}
    >
      <AdImpressionTracker adId={ad.id} />
      <button
        type="button"
        onClick={handleDismiss}
        aria-label={t('adCloseLabel')}
        title={t('adCloseLabel')}
        className="absolute top-2.5 end-2.5 z-20 w-7 h-7 rounded-full bg-slate-950/65 border border-white/15 text-white/80 hover:text-white hover:bg-slate-900 flex items-center justify-center transition-colors"
      >
        <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden>
          <line x1="18" y1="6" x2="6" y2="18" />
          <line x1="6" y1="6" x2="18" y2="18" />
        </svg>
      </button>

      <div className={`flex flex-col ${hasMedia ? 'sm:flex-row' : ''} items-stretch`}>
        {hasMedia && (
          <div className="sm:w-56 shrink-0">
            <AdMediaDisplay
              title={ad.title}
              mediaType={ad.mediaType}
              imageUrl={ad.imageUrl}
              videoUrl={ad.videoUrl}
              posterUrl={ad.posterUrl}
              aspectClassName="aspect-[16/9] sm:aspect-auto sm:h-full"
            />
          </div>
        )}
        <div className="flex-1 p-4 sm:p-5 flex flex-col justify-between gap-3">
          <div className="space-y-1.5 pe-8">
            <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold border ${theme.badge}`}>
              {t('sponsoredTag')}
            </span>
            <h3 className="text-white font-bold text-sm sm:text-base line-clamp-2">{ad.title}</h3>
            {ad.description && (
              <p className="text-white/75 text-xs sm:text-sm line-clamp-2">{ad.description}</p>
            )}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className={`text-xs ${theme.accentText} opacity-85 truncate`}>{ad.advertiserName}</span>
            <a
              href={`/api/ads/${ad.id}/click`}
              target="_blank"
              rel="noopener noreferrer sponsored"
              className={`inline-flex items-center px-4 py-1.5 rounded-xl text-xs font-bold transition-colors ${theme.cta}`}
            >
              {t('adVisitCta')}
            </a>
          </div>
        </div>
      </div>
    </div>
  )
}
