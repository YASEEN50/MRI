import { describe, expect, it } from 'vitest'
import { AdBoostTier, AdPlan, PaidAdPlacement } from '@prisma/client'
import { computeAdQuote, pickWeightedAdOrder } from './pricing'
import { detectAdMimeFromBytes, isValidAdMediaUrl, sanitizeBannerTheme } from './media'
import type { AdSettingsDTO } from './settings'

const SETTINGS: AdSettingsDTO = {
  id: 's1',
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
}

describe('ad pricing & weighted visibility', () => {
  it('computes base HOME_SIDEBAR standard price', () => {
    const q = computeAdQuote(SETTINGS, PaidAdPlacement.HOME_SIDEBAR, AdPlan.MONTHLY, AdBoostTier.STANDARD)
    expect(q.pricePi).toBe(25)
    expect(q.durationDays).toBe(30)
    expect(q.priorityWeight).toBe(100)
    expect(q.estimatedImpressionsMax).toBeGreaterThan(q.estimatedImpressionsMin)
  })

  it('scales price and estimated impressions by placement and boost tier', () => {
    const standard = computeAdQuote(SETTINGS, PaidAdPlacement.HOME_SIDEBAR, AdPlan.WEEKLY, AdBoostTier.STANDARD)
    const topPremium = computeAdQuote(SETTINGS, PaidAdPlacement.TOP_BANNER, AdPlan.WEEKLY, AdBoostTier.PREMIUM)
    expect(topPremium.pricePi).toBeCloseTo(10 * 1.6 * 2.2, 4)
    expect(topPremium.priorityWeight).toBeGreaterThan(standard.priorityWeight)
    expect(topPremium.estimatedImpressionsMin).toBeGreaterThan(standard.estimatedImpressionsMax)
  })

  it('respects limit and prioritizes higher weight with deterministic RNG', () => {
    const ads = [
      { id: 'low', priorityWeight: 50 },
      { id: 'high', priorityWeight: 500 },
    ]
    const result = pickWeightedAdOrder(ads, 1, () => 0.5)
    expect(result).toHaveLength(1)
    expect(result[0]?.id).toBe('high')
  })

  it('validates image-only ad URLs and rejects video/traversal/javascript schemes', () => {
    expect(isValidAdMediaUrl('https://cdn.example.com/ad.png')).toBe(true)
    expect(isValidAdMediaUrl('/api/ads/media/1234-abcd.png')).toBe(true)
    expect(isValidAdMediaUrl('/api/ads/media/1234-abcd.mp4')).toBe(false)
    expect(isValidAdMediaUrl('/api/ads/media/../../etc/passwd')).toBe(false)
    expect(isValidAdMediaUrl('javascript:alert(1)')).toBe(false)
  })

  it('accepts JPG/PNG/WebP magic bytes and rejects video bytes', () => {
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])
    const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0])
    const mp4 = Buffer.from([0, 0, 0, 0x20, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d])
    const webm = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0, 0, 0, 0, 0, 0, 0, 0])
    expect(detectAdMimeFromBytes(png)).toBe('image/png')
    expect(detectAdMimeFromBytes(jpg)).toBe('image/jpeg')
    expect(detectAdMimeFromBytes(mp4)).toBeNull()
    expect(detectAdMimeFromBytes(webm)).toBeNull()
  })

  it('sanitizes banner themes safely', () => {
    expect(sanitizeBannerTheme('emerald')).toBe('emerald')
    expect(sanitizeBannerTheme('unknown')).toBe('amber')
  })
})
