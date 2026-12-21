'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { useSession } from 'next-auth/react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import Link from 'next/link'
import Navbar from '@/components/common/Navbar'
import PiPaymentConsent from '@/components/payments/PiPaymentConsent'
import AdMediaDisplay from '@/components/ads/AdMediaDisplay'
import { payForAdvertisement, piPaymentErrorMessage } from '@/lib/pi/pi-payment-client'
import { useAppLocale } from '@/hooks/useAppLocale'
import {
  AD_BANNER_THEMES,
  AD_MAX_IMAGE_BYTES,
  AD_MAX_SERVER_FALLBACK_BYTES,
  AD_MAX_VIDEO_BYTES,
  AD_MAX_VIDEO_DURATION_SEC,
  getBannerThemeClasses,
  isAdVideoMimeType,
  isAllowedAdMimeType,
  type AdBannerTheme,
} from '@/lib/ads/media'

interface Pricing {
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

type AdPlan = 'WEEKLY' | 'MONTHLY'
type AdPlacement = 'TOP_BANNER' | 'EXPLORE_FEED' | 'HOME_SIDEBAR'
type AdBoostTier = 'STANDARD' | 'BOOSTED' | 'PREMIUM'
type MediaInputMode = 'upload' | 'url'

function computeClientQuote(
  pricing: Pricing | null,
  placement: AdPlacement,
  adPlan: AdPlan,
  boostTier: AdBoostTier,
) {
  if (!pricing) return null
  const basePrice = adPlan === 'WEEKLY' ? pricing.sidebarWeeklyPricePi : pricing.sidebarMonthlyPricePi
  const durationDays = adPlan === 'WEEKLY' ? 7 : pricing.defaultDurationDays
  const placementMultiplier =
    placement === 'TOP_BANNER'
      ? pricing.topBannerMultiplier || 1.6
      : placement === 'EXPLORE_FEED'
        ? pricing.exploreFeedMultiplier || 1.25
        : 1
  const boostMultiplier =
    boostTier === 'PREMIUM'
      ? pricing.premiumBoostMultiplier || 2.2
      : boostTier === 'BOOSTED'
        ? pricing.boostMultiplier || 1.5
        : 1
  const pricePi = Math.round(basePrice * placementMultiplier * boostMultiplier * 10000) / 10000
  const reachFactor = placement === 'TOP_BANNER' ? 1.65 : placement === 'EXPLORE_FEED' ? 1.25 : 1.0
  const midpoint = Math.round((pricing.dailyEstimatedImpressions || 300) * durationDays * reachFactor * boostMultiplier)
  const minImp = Math.max(100, Math.round((midpoint * 0.8) / 50) * 50)
  const maxImp = Math.max(minImp + 100, Math.round((midpoint * 1.2) / 50) * 50)
  return { pricePi, durationDays, placementMultiplier, boostMultiplier, minImp, maxImp }
}

function getVideoDurationSeconds(file: File): Promise<number> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const video = document.createElement('video')
    video.preload = 'metadata'
    video.onloadedmetadata = () => {
      URL.revokeObjectURL(url)
      resolve(video.duration)
    }
    video.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('Could not read video duration'))
    }
    video.src = url
  })
}

export default function AdvertisePage() {
  const { data: session, status } = useSession()
  const { locale, dir } = useAppLocale()
  const t = useTranslations('advertisePage')
  const router = useRouter()
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  const [pricing, setPricing] = useState<Pricing | null>(null)
  const [placement, setPlacement] = useState<AdPlacement>('TOP_BANNER')
  const [adPlan, setAdPlan] = useState<AdPlan>('MONTHLY')
  const [boostTier, setBoostTier] = useState<AdBoostTier>('STANDARD')
  const [bannerTheme, setBannerTheme] = useState<AdBannerTheme>('amber')
  const [mediaInputMode, setMediaInputMode] = useState<MediaInputMode>('upload')
  const [uploading, setUploading] = useState(false)
  const [uploadError, setUploadError] = useState<string | null>(null)
  const [uploadedMedia, setUploadedMedia] = useState<{
    mediaType: 'IMAGE' | 'VIDEO'
    url: string
    key: string | null
  } | null>(null)

  const [form, setForm] = useState({
    title: '',
    description: '',
    linkUrl: '',
    advertiserName: '',
    advertiserEmail: '',
    advertiserPhone: '',
    imageUrl: '',
    videoUrl: '',
  })
  const [submitting, setSubmitting] = useState(false)
  const [paymentConsent, setPaymentConsent] = useState(false)
  const [result, setResult] = useState<{ type: 'success' | 'error'; msg: string } | null>(null)

  useEffect(() => {
    if (status === 'unauthenticated') {
      router.push('/login?callbackUrl=/advertise')
    }
  }, [status, router])

  useEffect(() => {
    fetch('/api/ads/pricing')
      .then((r) => r.json())
      .then((d) => {
        if (d.data) setPricing(d.data)
      })
      .catch(() => {})
  }, [])

  useEffect(() => {
    if (session?.user?.email && !form.advertiserEmail) {
      setForm((f) => ({ ...f, advertiserEmail: session.user!.email! }))
    }
  }, [session, form.advertiserEmail])

  const quote = useMemo(
    () => computeClientQuote(pricing, placement, adPlan, boostTier),
    [pricing, placement, adPlan, boostTier],
  )

  const activeMediaPreview = useMemo(() => {
    if (uploadedMedia) {
      return {
        mediaType: uploadedMedia.mediaType,
        imageUrl: uploadedMedia.mediaType === 'IMAGE' ? uploadedMedia.url : '',
        videoUrl: uploadedMedia.mediaType === 'VIDEO' ? uploadedMedia.url : '',
      }
    }
    if (form.videoUrl.trim()) {
      return { mediaType: 'VIDEO' as const, imageUrl: form.imageUrl.trim(), videoUrl: form.videoUrl.trim() }
    }
    if (form.imageUrl.trim()) {
      return { mediaType: 'IMAGE' as const, imageUrl: form.imageUrl.trim(), videoUrl: '' }
    }
    return { mediaType: 'NONE' as const, imageUrl: '', videoUrl: '' }
  }, [uploadedMedia, form.imageUrl, form.videoUrl])

  const theme = getBannerThemeClasses(bannerTheme)

  async function uploadViaServer(file: File) {
    const fd = new FormData()
    fd.append('file', file)
    const res = await fetch('/api/ads/upload', {
      method: 'POST',
      credentials: 'include',
      body: fd,
    })
    const json = await res.json()
    if (!res.ok || json.success === false || !json.data?.url) {
      throw new Error(json.error?.message ?? json.data?.message ?? t('uploadFailed'))
    }
    return {
      url: String(json.data.url),
      key: typeof json.data.key === 'string' ? json.data.key : null,
      mediaType: json.data.mediaType === 'VIDEO' ? ('VIDEO' as const) : ('IMAGE' as const),
    }
  }

  async function handleFileSelected(file: File | undefined) {
    if (!file) return
    setUploadError(null)

    if (!isAllowedAdMimeType(file.type)) {
      setUploadError(t('uploadInvalidType'))
      return
    }

    const isVideo = isAdVideoMimeType(file.type)
    const maxBytes = isVideo ? AD_MAX_VIDEO_BYTES : AD_MAX_IMAGE_BYTES
    if (file.size > maxBytes) {
      setUploadError(t('uploadTooLarge', { mb: Math.round(maxBytes / (1024 * 1024)) }))
      return
    }

    if (isVideo) {
      try {
        const dur = await getVideoDurationSeconds(file)
        if (dur > AD_MAX_VIDEO_DURATION_SEC + 0.5) {
          setUploadError(t('uploadVideoTooLong', { sec: AD_MAX_VIDEO_DURATION_SEC }))
          return
        }
      } catch {
        setUploadError(t('uploadFailed'))
        return
      }
    }

    setUploading(true)
    try {
      const presignRes = await fetch('/api/ads/upload-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ contentType: file.type, sizeBytes: file.size }),
      })
      const presignJson = await presignRes.json()
      if (!presignRes.ok || presignJson.success === false || !presignJson.data) {
        throw new Error(presignJson.error?.message ?? t('uploadFailed'))
      }

      const info = presignJson.data as {
        mode: 'presigned' | 'local'
        uploadUrl: string
        publicUrl: string | null
        key: string | null
        mediaType: 'IMAGE' | 'VIDEO'
      }

      if (info.mode === 'presigned' && info.publicUrl) {
        try {
          const putRes = await fetch(info.uploadUrl, {
            method: 'PUT',
            headers: { 'Content-Type': file.type },
            body: file,
          })
          if (!putRes.ok) {
            throw new Error('PUT_FAILED')
          }
          setUploadedMedia({
            mediaType: info.mediaType,
            url: info.publicUrl,
            key: info.key,
          })
          setForm((f) => ({ ...f, imageUrl: '', videoUrl: '' }))
        } catch {
          // Graceful fallback if R2 CORS isn't configured yet and file fits server body limit
          if (file.size <= AD_MAX_SERVER_FALLBACK_BYTES) {
            const uploaded = await uploadViaServer(file)
            setUploadedMedia(uploaded)
            setForm((f) => ({ ...f, imageUrl: '', videoUrl: '' }))
          } else {
            throw new Error(t('uploadCorsFallbackHint'))
          }
        }
      } else {
        const uploaded = await uploadViaServer(file)
        setUploadedMedia(uploaded)
        setForm((f) => ({ ...f, imageUrl: '', videoUrl: '' }))
      }
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : t('uploadFailed'))
    } finally {
      setUploading(false)
      if (fileInputRef.current) fileInputRef.current.value = ''
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (status !== 'authenticated') {
      router.push('/login?callbackUrl=/advertise')
      return
    }
    if (!pricing?.isAcceptingRequests) {
      setResult({ type: 'error', msg: t('requestsPausedError') })
      return
    }
    if (!paymentConsent) {
      setResult({ type: 'error', msg: t('consentRequired') })
      return
    }
    setSubmitting(true)
    setResult(null)
    try {
      const imageUrl =
        uploadedMedia?.mediaType === 'IMAGE'
          ? uploadedMedia.url
          : form.imageUrl.trim() || undefined
      const videoUrl =
        uploadedMedia?.mediaType === 'VIDEO'
          ? uploadedMedia.url
          : form.videoUrl.trim() || undefined

      const res = await fetch('/api/ads/request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          title: form.title,
          description: form.description || undefined,
          linkUrl: form.linkUrl,
          advertiserName: form.advertiserName,
          advertiserEmail: form.advertiserEmail,
          advertiserPhone: form.advertiserPhone || undefined,
          imageUrl,
          videoUrl,
          mediaKey: uploadedMedia?.key ?? undefined,
          mediaType: videoUrl ? 'VIDEO' : imageUrl ? 'IMAGE' : 'NONE',
          placement,
          adPlan,
          boostTier,
          bannerTheme,
        }),
      })
      const data = await res.json()
      const payload = data.data ?? data
      if (!res.ok || data.success === false || payload?.error || data.error) {
        setResult({
          type: 'error',
          msg: data.error?.message ?? payload?.message ?? t('genericError'),
        })
        return
      }
      const { id, pricePi } = payload as { id: string; pricePi: number }
      await payForAdvertisement(id, pricePi, adPlan, form.title)
      setResult({ type: 'success', msg: t('paymentSuccess') })
      setUploadedMedia(null)
      setForm({
        title: '',
        description: '',
        linkUrl: '',
        advertiserName: '',
        advertiserEmail: session?.user?.email ?? '',
        advertiserPhone: '',
        imageUrl: '',
        videoUrl: '',
      })
    } catch (err) {
      setResult({ type: 'error', msg: piPaymentErrorMessage(err) })
    } finally {
      setSubmitting(false)
    }
  }

  if (status === 'loading') {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div className="animate-spin w-8 h-8 border-2 border-amber-500 border-t-transparent rounded-full" />
      </div>
    )
  }

  const placements: Array<{ id: AdPlacement; title: string; desc: string; mult: number }> = [
    {
      id: 'TOP_BANNER',
      title: t('placementTopBanner'),
      desc: t('placementTopBannerDesc'),
      mult: pricing?.topBannerMultiplier ?? 1.6,
    },
    {
      id: 'EXPLORE_FEED',
      title: t('placementExploreFeed'),
      desc: t('placementExploreFeedDesc'),
      mult: pricing?.exploreFeedMultiplier ?? 1.25,
    },
    {
      id: 'HOME_SIDEBAR',
      title: t('placementHomeSidebar'),
      desc: t('placementHomeSidebarDesc'),
      mult: 1,
    },
  ]

  const boosts: Array<{ id: AdBoostTier; title: string; desc: string; mult: number }> = [
    {
      id: 'STANDARD',
      title: t('boostStandard'),
      desc: t('boostStandardDesc'),
      mult: 1,
    },
    {
      id: 'BOOSTED',
      title: t('boostBoosted'),
      desc: t('boostBoostedDesc'),
      mult: pricing?.boostMultiplier ?? 1.5,
    },
    {
      id: 'PREMIUM',
      title: t('boostPremium'),
      desc: t('boostPremiumDesc'),
      mult: pricing?.premiumBoostMultiplier ?? 2.2,
    },
  ]

  return (
    <div className="min-h-screen bg-background" dir={dir}>
      <Navbar locale={locale} />
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-10 pb-24 md:pb-12 space-y-6">
        <div>
          <h1 className="text-3xl font-bold text-white mb-2">{t('title')}</h1>
          <p className="text-slate-400 text-sm leading-relaxed">{t('subtitle')}</p>
        </div>

        {/* 1. Placement */}
        <div className="mpi-card p-5 sm:p-6 space-y-3">
          <h2 className="text-white font-semibold">{t('choosePlacement')}</h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {placements.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setPlacement(item.id)}
                className={`p-4 rounded-xl border text-start transition-all ${
                  placement === item.id
                    ? 'border-amber-400/60 bg-amber-500/10'
                    : 'border-white/10 bg-white/[0.02] hover:border-white/25'
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-1">
                  <p className="text-white font-semibold text-sm">{item.title}</p>
                  <span className="text-[11px] font-mono text-amber-300 shrink-0" dir="ltr">
                    ×{item.mult}
                  </span>
                </div>
                <p className="text-slate-400 text-xs leading-relaxed">{item.desc}</p>
              </button>
            ))}
          </div>
        </div>

        {/* 2. Duration & Visibility Boost */}
        <div className="mpi-card p-5 sm:p-6 space-y-5">
          <div>
            <h2 className="text-white font-semibold mb-3">{t('chooseDuration')}</h2>
            {pricing ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {([
                  { key: 'WEEKLY' as const, label: t('planWeekly'), days: 7 },
                  { key: 'MONTHLY' as const, label: t('planMonthly'), days: pricing.defaultDurationDays },
                ]).map((plan) => {
                  const pq = computeClientQuote(pricing, placement, plan.key, boostTier)
                  return (
                    <button
                      key={plan.key}
                      type="button"
                      onClick={() => setAdPlan(plan.key)}
                      className={`p-4 rounded-xl border text-start transition-all ${
                        adPlan === plan.key
                          ? 'border-amber-500/50 bg-amber-500/10'
                          : 'border-white/10 bg-white/[0.02] hover:border-white/20'
                      }`}
                    >
                      <p className="text-white font-semibold">{plan.label}</p>
                      <p className="text-amber-300 text-lg font-bold mt-1" dir="ltr">
                        {pq?.pricePi ?? 0} π
                      </p>
                      <p className="text-slate-500 text-xs mt-1">{t('daysShown', { days: plan.days })}</p>
                    </button>
                  )
                })}
              </div>
            ) : (
              <p className="text-slate-500 text-sm">{t('loadingPricing')}</p>
            )}
          </div>

          <div>
            <h2 className="text-white font-semibold mb-3">{t('chooseBoost')}</h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {boosts.map((item) => {
                const bq = computeClientQuote(pricing, placement, adPlan, item.id)
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setBoostTier(item.id)}
                    className={`p-3.5 rounded-xl border text-start transition-all ${
                      boostTier === item.id
                        ? 'border-emerald-400/50 bg-emerald-500/10'
                        : 'border-white/10 bg-white/[0.02] hover:border-white/20'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <span className="text-white font-semibold text-sm">{item.title}</span>
                      <span className="text-[11px] font-mono text-emerald-300" dir="ltr">×{item.mult}</span>
                    </div>
                    <p className="text-slate-400 text-xs">{item.desc}</p>
                    {bq && (
                      <p className="text-[11px] text-amber-200 mt-2 tabular-nums">
                        {t('estimatedReachShort', {
                          min: bq.minImp.toLocaleString(),
                          max: bq.maxImp.toLocaleString(),
                        })}
                      </p>
                    )}
                  </button>
                )
              })}
            </div>
          </div>

          {quote && (
            <div className="rounded-xl bg-amber-500/10 border border-amber-500/25 p-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-xs text-amber-200/80">{t('estimatedReachLabel')}</p>
                <p className="text-white font-bold text-lg tabular-nums">
                  {quote.minImp.toLocaleString()} – {quote.maxImp.toLocaleString()} {t('impressionsUnit')}
                </p>
              </div>
              <div className="text-end">
                <p className="text-xs text-amber-200/80">{t('totalPriceLabel')}</p>
                <p className="text-amber-300 font-bold text-xl tabular-nums" dir="ltr">
                  {quote.pricePi} π
                </p>
              </div>
            </div>
          )}

          {!pricing?.isAcceptingRequests && pricing && (
            <p className="text-red-400 text-sm">{t('requestsPaused')}</p>
          )}
        </div>

        {/* 3. Banner Theme */}
        <div className="mpi-card p-5 sm:p-6 space-y-3">
          <h2 className="text-white font-semibold">{t('chooseTheme')}</h2>
          <div className="flex flex-wrap gap-2.5">
            {AD_BANNER_THEMES.map((th) => {
              const tc = getBannerThemeClasses(th)
              return (
                <button
                  key={th}
                  type="button"
                  onClick={() => setBannerTheme(th)}
                  className={`px-4 py-2 rounded-xl border text-xs font-semibold flex items-center gap-2 transition-all bg-gradient-to-r ${tc.bar} ${
                    bannerTheme === th ? 'ring-2 ring-white/70 border-white/50 text-white' : 'border-white/15 text-white/80'
                  }`}
                >
                  <span className={`w-2.5 h-2.5 rounded-full ${tc.dot}`} aria-hidden />
                  {t(`theme_${th}`)}
                </button>
              )
            })}
          </div>
        </div>

        {/* 4. Form + Media Upload */}
        <form onSubmit={handleSubmit} className="mpi-card p-5 sm:p-6 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm text-slate-300 mb-1.5">{t('fields.advertiserName')}</label>
              <input
                type="text"
                required
                value={form.advertiserName}
                onChange={(e) => setForm((f) => ({ ...f, advertiserName: e.target.value }))}
                className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white text-sm focus:outline-none focus:border-primary/40"
              />
            </div>
            <div>
              <label className="block text-sm text-slate-300 mb-1.5">{t('fields.advertiserEmail')}</label>
              <input
                type="email"
                required
                value={form.advertiserEmail}
                onChange={(e) => setForm((f) => ({ ...f, advertiserEmail: e.target.value }))}
                className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white text-sm focus:outline-none focus:border-primary/40"
              />
            </div>
            <div>
              <label className="block text-sm text-slate-300 mb-1.5">{t('fields.advertiserPhone')}</label>
              <input
                type="text"
                value={form.advertiserPhone}
                onChange={(e) => setForm((f) => ({ ...f, advertiserPhone: e.target.value }))}
                className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white text-sm focus:outline-none focus:border-primary/40"
              />
            </div>
            <div>
              <label className="block text-sm text-slate-300 mb-1.5">{t('fields.linkUrl')}</label>
              <input
                type="url"
                required
                value={form.linkUrl}
                onChange={(e) => setForm((f) => ({ ...f, linkUrl: e.target.value }))}
                placeholder="https://..."
                className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white text-sm focus:outline-none focus:border-primary/40"
              />
            </div>
          </div>

          <div>
            <label className="block text-sm text-slate-300 mb-1.5">{t('fields.title')}</label>
            <input
              type="text"
              required
              maxLength={120}
              value={form.title}
              onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
              className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white text-sm focus:outline-none focus:border-primary/40"
            />
          </div>

          <div>
            <label className="block text-sm text-slate-300 mb-1.5">{t('fields.description')}</label>
            <textarea
              value={form.description}
              onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
              rows={3}
              maxLength={500}
              className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white text-sm focus:outline-none focus:border-primary/40 resize-none"
            />
          </div>

          {/* Media Uploader */}
          <div className="rounded-xl border border-white/10 bg-white/[0.02] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-medium text-white">{t('mediaSectionTitle')}</p>
              <div className="inline-flex rounded-lg bg-white/5 border border-white/10 p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setMediaInputMode('upload')}
                  className={`px-3 py-1 rounded-md transition-colors ${
                    mediaInputMode === 'upload' ? 'bg-amber-500/20 text-amber-200' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {t('mediaModeUpload')}
                </button>
                <button
                  type="button"
                  onClick={() => setMediaInputMode('url')}
                  className={`px-3 py-1 rounded-md transition-colors ${
                    mediaInputMode === 'url' ? 'bg-amber-500/20 text-amber-200' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {t('mediaModeUrl')}
                </button>
              </div>
            </div>

            {mediaInputMode === 'upload' ? (
              <div className="space-y-3">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,video/mp4,video/webm"
                  onChange={(e) => void handleFileSelected(e.target.files?.[0])}
                  className="sr-only"
                />
                <button
                  type="button"
                  disabled={uploading}
                  onClick={() => fileInputRef.current?.click()}
                  className="w-full py-6 px-4 rounded-xl border-2 border-dashed border-white/15 hover:border-amber-400/40 bg-white/[0.02] text-center transition-colors disabled:opacity-50"
                >
                  <p className="text-sm font-medium text-slate-200">
                    {uploading ? t('uploadingMedia') : t('uploadDropLabel')}
                  </p>
                  <p className="text-xs text-slate-500 mt-1">{t('uploadHints')}</p>
                </button>

                {uploadedMedia && (
                  <div className="flex items-center justify-between gap-2 text-xs text-emerald-300 bg-emerald-500/10 border border-emerald-500/20 rounded-lg px-3 py-2">
                    <span>
                      {uploadedMedia.mediaType === 'VIDEO' ? t('uploadedVideoOk') : t('uploadedImageOk')}
                    </span>
                    <button
                      type="button"
                      onClick={() => setUploadedMedia(null)}
                      className="text-red-300 hover:underline shrink-0"
                    >
                      {t('removeMedia')}
                    </button>
                  </div>
                )}

                {uploadError && (
                  <p className="text-xs text-red-400 bg-red-500/10 border border-red-500/20 rounded-lg px-3 py-2">
                    {uploadError}
                  </p>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-400 mb-1">{t('fields.imageUrl')}</label>
                  <input
                    type="url"
                    value={form.imageUrl}
                    onChange={(e) => {
                      setUploadedMedia(null)
                      setForm((f) => ({ ...f, imageUrl: e.target.value }))
                    }}
                    placeholder="https://..."
                    className="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2.5 text-white text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">{t('fields.videoUrl')}</label>
                  <input
                    type="url"
                    value={form.videoUrl}
                    onChange={(e) => {
                      setUploadedMedia(null)
                      setForm((f) => ({ ...f, videoUrl: e.target.value }))
                    }}
                    placeholder="https://...mp4"
                    className="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2.5 text-white text-sm"
                  />
                </div>
              </div>
            )}
          </div>

          {/* 5. Live Preview */}
          <div className="space-y-2 pt-2">
            <p className="text-xs font-semibold text-slate-400 uppercase tracking-wide">
              {t('livePreviewTitle')}
            </p>
            {placement === 'TOP_BANNER' ? (
              <div className={`rounded-xl bg-gradient-to-r ${theme.bar} border ${theme.border} px-4 py-2.5 flex items-center gap-3`}>
                {(activeMediaPreview.imageUrl || activeMediaPreview.videoUrl) && (
                  <div className="w-10 h-10 rounded-lg overflow-hidden shrink-0 border border-white/20 bg-slate-900 flex items-center justify-center text-white text-xs">
                    {activeMediaPreview.videoUrl ? (
                      <svg className="w-4 h-4" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
                        <path d="M8 5v14l11-7z" />
                      </svg>
                    ) : (
                      /* eslint-disable-next-line @next/next/no-img-element */
                      <img src={activeMediaPreview.imageUrl} alt="" className="w-full h-full object-cover" />
                    )}
                  </div>
                )}
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${theme.badge}`}>
                      {t('previewSponsored')}
                    </span>
                    <span className="text-white text-sm font-semibold truncate">
                      {form.title || t('previewTitlePlaceholder')}
                    </span>
                  </div>
                  {(form.description || !form.title) && (
                    <p className="text-white/75 text-xs truncate mt-0.5">
                      {form.description || t('previewDescPlaceholder')}
                    </p>
                  )}
                </div>
                <span className="w-7 h-7 rounded-lg bg-white/10 text-white/70 flex items-center justify-center shrink-0" aria-hidden>
                  ×
                </span>
              </div>
            ) : (
              <div className={`rounded-2xl overflow-hidden border ${theme.cardBorder} bg-surface-card max-w-md`}>
                <AdMediaDisplay
                  title={form.title || 'preview'}
                  mediaType={activeMediaPreview.mediaType}
                  imageUrl={activeMediaPreview.imageUrl || null}
                  videoUrl={activeMediaPreview.videoUrl || null}
                  aspectClassName="aspect-[16/9]"
                />
                <div className="p-4 space-y-1">
                  <span className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-semibold border ${theme.badge}`}>
                    {t('previewSponsored')}
                  </span>
                  <h3 className="text-white font-semibold text-sm">
                    {form.title || t('previewTitlePlaceholder')}
                  </h3>
                  <p className="text-slate-400 text-xs line-clamp-2">
                    {form.description || t('previewDescPlaceholder')}
                  </p>
                  <p className="text-slate-500 text-xs">{form.advertiserName || t('fields.advertiserName')}</p>
                </div>
              </div>
            )}
          </div>

          {result && (
            <div
              className={`px-4 py-3 rounded-xl text-sm ${
                result.type === 'success'
                  ? 'bg-success/10 border border-success/20 text-success'
                  : 'bg-red-500/10 border border-red-500/20 text-red-400'
              }`}
            >
              {result.msg}
            </div>
          )}

          <PiPaymentConsent
            checked={paymentConsent}
            onCheckedChange={setPaymentConsent}
            amount={quote?.pricePi}
            serviceLabel={t('serviceLabel')}
          />

          <button
            type="submit"
            disabled={submitting || uploading || !pricing?.isAcceptingRequests || !paymentConsent}
            className="w-full py-3 rounded-xl font-semibold text-sm text-white bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 disabled:opacity-50 transition-all"
          >
            {submitting
              ? t('paying')
              : quote != null
                ? t('submitWithPrice', { price: quote.pricePi })
                : t('submitDefault')}
          </button>
        </form>

        <p className="text-slate-500 text-xs text-center">
          {t('inquiryPrefix')}{' '}
          <Link href="/contact" className="text-accent hover:underline">
            {t('contactLink')}
          </Link>
        </p>
      </div>
    </div>
  )
}
