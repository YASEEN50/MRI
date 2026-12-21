'use client'

import { useEffect, useMemo, useState } from 'react'
import { useTranslations } from 'next-intl'
import { getBannerThemeClasses } from '@/lib/ads/media'
import AdMediaDisplay from '@/components/ads/AdMediaDisplay'
import { trackAdImpression } from '@/components/ads/AdImpressionTracker'

export interface TopAdBannerItem {
  id: string
  title: string
  description?: string | null
  imageUrl?: string | null
  mediaType?: string | null
  videoUrl?: string | null
  posterUrl?: string | null
  bannerTheme?: string | null
  linkUrl: string
  advertiserName: string
}

interface TopAdBannerProps {
  ads: TopAdBannerItem[]
  rotationSec?: number
}

const DISMISS_STORAGE_KEY = 'mri_dismissed_top_ads_v1'

function loadDismissedIds(): string[] {
  try {
    const raw = window.sessionStorage.getItem(DISMISS_STORAGE_KEY)
    const parsed = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}

function saveDismissedId(adId: string) {
  try {
    const prev = loadDismissedIds()
    if (!prev.includes(adId)) {
      window.sessionStorage.setItem(DISMISS_STORAGE_KEY, JSON.stringify([...prev.slice(-50), adId]))
    }
  } catch {
    // ignore storage quota / privacy mode errors
  }
}

export default function TopAdBanner({ ads, rotationSec = 7 }: TopAdBannerProps) {
  const t = useTranslations('widgetsExtra')
  const [dismissedIds, setDismissedIds] = useState<string[]>([])
  const [mounted, setMounted] = useState(false)
  const [activeIndex, setActiveIndex] = useState(0)
  const [paused, setPaused] = useState(false)
  const [transitioning, setTransitioning] = useState(false)
  const [previewAd, setPreviewAd] = useState<TopAdBannerItem | null>(null)

  useEffect(() => {
    setDismissedIds(loadDismissedIds())
    setMounted(true)
  }, [])

  const visibleAds = useMemo(
    () => ads.filter((ad) => !dismissedIds.includes(ad.id)),
    [ads, dismissedIds],
  )

  const currentIndex = visibleAds.length > 0 ? activeIndex % visibleAds.length : 0
  const currentAd = visibleAds[currentIndex] ?? null

  useEffect(() => {
    if (!mounted || !currentAd) return
    trackAdImpression(currentAd.id)
  }, [mounted, currentAd])

  useEffect(() => {
    if (!mounted || visibleAds.length <= 1 || paused || previewAd) return
    const ms = Math.max(4, Math.min(30, rotationSec)) * 1000
    const timer = window.setInterval(() => {
      setTransitioning(true)
      window.setTimeout(() => {
        setActiveIndex((prev) => (prev + 1) % visibleAds.length)
        setTransitioning(false)
      }, 220)
    }, ms)
    return () => window.clearInterval(timer)
  }, [mounted, visibleAds.length, paused, rotationSec, previewAd])

  if (!mounted || !currentAd) return null

  const theme = getBannerThemeClasses(currentAd.bannerTheme)
  const hasMedia = Boolean(currentAd.videoUrl || currentAd.imageUrl)

  function handleDismiss() {
    if (!currentAd) return
    saveDismissedId(currentAd.id)
    setDismissedIds((prev) => (prev.includes(currentAd.id) ? prev : [...prev, currentAd.id]))
    setActiveIndex(0)
  }

  return (
    <>
      <div
        role="region"
        aria-label={t('sponsoredAdsTitle')}
        onMouseEnter={() => setPaused(true)}
        onMouseLeave={() => setPaused(false)}
        onFocus={() => setPaused(true)}
        onBlur={() => setPaused(false)}
        className={`relative w-full bg-gradient-to-r ${theme.bar} border-b ${theme.border} shadow-md animate-fade-in`}
      >
        <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 py-2.5 flex items-center gap-3">
          {hasMedia && (
            <button
              type="button"
              onClick={() => setPreviewAd(currentAd)}
              title={t('adPreviewMedia')}
              className="relative w-11 h-11 rounded-lg overflow-hidden shrink-0 border border-white/20 bg-slate-950/60 hover:scale-105 transition-transform"
            >
              {currentAd.videoUrl ? (
                <>
                  {currentAd.posterUrl || currentAd.imageUrl ? (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img
                      src={currentAd.posterUrl || currentAd.imageUrl || ''}
                      alt={currentAd.title}
                      className="w-full h-full object-cover opacity-80"
                    />
                  ) : (
                    <div className="w-full h-full bg-slate-900" />
                  )}
                  <span className="absolute inset-0 flex items-center justify-center bg-black/35 text-white">
                    <svg className="w-4 h-4" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
                      <path d="M8 5v14l11-7z" />
                    </svg>
                  </span>
                </>
              ) : (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  src={currentAd.imageUrl || ''}
                  alt={currentAd.title}
                  className="w-full h-full object-cover"
                />
              )}
            </button>
          )}

          <div
            className={`flex-1 min-w-0 transition-all duration-300 ${
              transitioning ? 'opacity-0 -translate-y-1' : 'opacity-100 translate-y-0'
            }`}
          >
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold border ${theme.badge} shrink-0`}
              >
                <span className={`w-1.5 h-1.5 rounded-full ${theme.dot}`} aria-hidden />
                {t('sponsoredTag')}
              </span>
              <a
                href={`/api/ads/${currentAd.id}/click`}
                target="_blank"
                rel="noopener noreferrer sponsored"
                className="text-white font-semibold text-xs sm:text-sm hover:underline truncate max-w-full"
              >
                {currentAd.title}
              </a>
              <span className={`hidden md:inline text-[11px] ${theme.accentText} opacity-80 truncate`}>
                — {currentAd.advertiserName}
              </span>
            </div>
            {currentAd.description && (
              <p className="text-white/75 text-[11px] sm:text-xs line-clamp-1 mt-0.5">
                {currentAd.description}
              </p>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {visibleAds.length > 1 && (
              <div className="hidden sm:flex items-center gap-1" aria-hidden>
                {visibleAds.map((ad, idx) => (
                  <button
                    key={ad.id}
                    type="button"
                    tabIndex={-1}
                    onClick={() => setActiveIndex(idx)}
                    className={`h-1.5 rounded-full transition-all ${
                      idx === currentIndex ? `w-4 ${theme.dot}` : 'w-1.5 bg-white/30 hover:bg-white/50'
                    }`}
                  />
                ))}
              </div>
            )}

            <a
              href={`/api/ads/${currentAd.id}/click`}
              target="_blank"
              rel="noopener noreferrer sponsored"
              className={`hidden sm:inline-flex items-center px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${theme.cta}`}
            >
              {t('adVisitCta')}
            </a>

            <button
              type="button"
              onClick={handleDismiss}
              aria-label={t('adCloseLabel')}
              title={t('adCloseLabel')}
              className="w-8 h-8 rounded-lg flex items-center justify-center text-white/80 hover:text-white hover:bg-white/15 transition-colors"
            >
              <svg
                className="w-4 h-4"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden
              >
                <line x1="18" y1="6" x2="6" y2="18" />
                <line x1="6" y1="6" x2="18" y2="18" />
              </svg>
            </button>
          </div>
        </div>
      </div>

      {previewAd && (
        <div
          className="fixed inset-0 z-[70] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setPreviewAd(null)}
        >
          <div
            className="w-full max-w-lg rounded-2xl overflow-hidden bg-surface-elevated border border-white/15 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <AdMediaDisplay
              title={previewAd.title}
              mediaType={previewAd.mediaType}
              imageUrl={previewAd.imageUrl}
              videoUrl={previewAd.videoUrl}
              posterUrl={previewAd.posterUrl}
              aspectClassName="aspect-[16/9]"
            />
            <div className="p-4 space-y-2">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[11px] text-amber-300 font-medium">{t('sponsoredTag')} · {previewAd.advertiserName}</p>
                  <h3 className="text-white font-bold text-base">{previewAd.title}</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setPreviewAd(null)}
                  aria-label={t('adCloseLabel')}
                  className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-300 hover:bg-white/10"
                >
                  <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden>
                    <line x1="18" y1="6" x2="6" y2="18" />
                    <line x1="6" y1="6" x2="18" y2="18" />
                  </svg>
                </button>
              </div>
              {previewAd.description && (
                <p className="text-slate-300 text-sm leading-relaxed">{previewAd.description}</p>
              )}
              <a
                href={`/api/ads/${previewAd.id}/click`}
                target="_blank"
                rel="noopener noreferrer sponsored"
                className="inline-flex items-center justify-center w-full py-2.5 rounded-xl bg-amber-400 text-slate-950 text-sm font-bold hover:bg-amber-300 transition-colors mt-2"
              >
                {t('adVisitCta')}
              </a>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
