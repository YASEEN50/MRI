'use client'

import { useEffect, useRef } from 'react'

const SESSION_KEY = 'mri_ad_impressions_v1'

function markImpressionSent(adId: string): boolean {
  try {
    const raw = window.sessionStorage.getItem(SESSION_KEY)
    const seen: string[] = raw ? (JSON.parse(raw) as string[]) : []
    if (seen.includes(adId)) return false
    seen.push(adId)
    window.sessionStorage.setItem(SESSION_KEY, JSON.stringify(seen.slice(-100)))
    return true
  } catch {
    return true
  }
}

export function trackAdImpression(adId: string) {
  if (!adId || typeof window === 'undefined') return
  if (!markImpressionSent(adId)) return
  const url = `/api/ads/${encodeURIComponent(adId)}/impression`
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
      navigator.sendBeacon(url)
      return
    }
  } catch {
    // fallback below
  }
  void fetch(url, { method: 'POST', keepalive: true }).catch(() => {})
}

export default function AdImpressionTracker({ adId }: { adId: string }) {
  const ref = useRef<HTMLSpanElement | null>(null)

  useEffect(() => {
    const el = ref.current
    if (!el || !adId) return

    if (typeof IntersectionObserver === 'undefined') {
      trackAdImpression(adId)
      return
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          trackAdImpression(adId)
          observer.disconnect()
        }
      },
      { threshold: 0.25 },
    )
    observer.observe(el)
    return () => observer.disconnect()
  }, [adId])

  return <span ref={ref} className="sr-only" aria-hidden />
}
