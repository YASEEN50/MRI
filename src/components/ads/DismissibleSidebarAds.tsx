'use client'

import { useEffect, useState } from 'react'
import AdMediaDisplay from '@/components/ads/AdMediaDisplay'
import AdImpressionTracker from '@/components/ads/AdImpressionTracker'
import { getBannerThemeClasses } from '@/lib/ads/media'
import type { HomeSidebarAd } from '@/lib/home/get-home-ads'

const DISMISS_KEY = 'mri_dismissed_sidebar_ads_v1'

function loadDismissed(): string[] {
  try {
    const raw = window.sessionStorage.getItem(DISMISS_KEY)
    const parsed = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}

interface DismissibleSidebarAdsProps {
  ads: HomeSidebarAd[]
  variant: 'sidebar' | 'section'
  sponsoredLabel: string
  closeLabel: string
}

export default function DismissibleSidebarAds({
  ads,
  variant,
  sponsoredLabel,
  closeLabel,
}: DismissibleSidebarAdsProps) {
  const [dismissedIds, setDismissedIds] = useState<string[]>([])

  useEffect(() => {
    setDismissedIds(loadDismissed())
  }, [])

  function handleDismiss(adId: string) {
    const next = dismissedIds.includes(adId) ? dismissedIds : [...dismissedIds, adId]
    setDismissedIds(next)
    try {
      window.sessionStorage.setItem(DISMISS_KEY, JSON.stringify(next.slice(-50)))
    } catch {
      // ignore storage errors
    }
  }

  const visible = ads.filter((ad) => !dismissedIds.includes(ad.id))
  if (visible.length === 0) return null

  const isSection = variant === 'section'

  return (
    <div className={isSection ? 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4' : 'space-y-4'}>
      {visible.map((ad) => {
        const theme = getBannerThemeClasses(ad.bannerTheme)
        return (
          <div
            key={ad.id}
            className={`relative mpi-card block overflow-hidden border ${theme.cardBorder} transition-all duration-300 group`}
          >
            <AdImpressionTracker adId={ad.id} />
            <button
              type="button"
              onClick={() => handleDismiss(ad.id)}
              aria-label={closeLabel}
              title={closeLabel}
              className="absolute top-2.5 end-2.5 z-20 w-8 h-8 rounded-full bg-slate-950/75 border border-white/30 text-white hover:bg-slate-900 hover:border-white/50 shadow-md flex items-center justify-center transition-colors"
            >
              <svg
                className="w-4 h-4"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden
              >
                <line x1="18" y1="6" x2="6" y2="18" />
                <line x1="6" y1="6" x2="18" y2="18" />
              </svg>
            </button>

            {ad.imageUrl && (
              <AdMediaDisplay
                title={ad.title}
                imageUrl={ad.imageUrl}
                aspectClassName="aspect-[16/9]"
              />
            )}
            <a
              href={`/api/ads/${ad.id}/click`}
              target="_blank"
              rel="noopener noreferrer sponsored"
              className="block p-4"
            >
              <div className="flex items-center justify-between gap-2 mb-1.5 pe-10">
                <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${theme.badge} shrink-0`}>
                  {sponsoredLabel}
                </span>
                <span className="text-[11px] text-slate-400 truncate">{ad.advertiserName}</span>
              </div>
              <h3 className="text-white font-semibold text-sm mb-1 line-clamp-2 group-hover:text-amber-300 transition-colors">
                {ad.title}
              </h3>
              {ad.description && (
                <p className="text-slate-400 text-xs line-clamp-2 leading-relaxed">{ad.description}</p>
              )}
            </a>
          </div>
        )
      })}
    </div>
  )
}
