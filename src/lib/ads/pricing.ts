import { AdBoostTier, AdPlan, PaidAdPlacement } from '@prisma/client'
import type { AdSettingsDTO } from '@/lib/ads/settings'

export const AD_PLACEMENTS: readonly PaidAdPlacement[] = [
  PaidAdPlacement.TOP_BANNER,
  PaidAdPlacement.EXPLORE_FEED,
  PaidAdPlacement.HOME_SIDEBAR,
] as const

export const AD_BOOST_TIERS: readonly AdBoostTier[] = [
  AdBoostTier.STANDARD,
  AdBoostTier.BOOSTED,
  AdBoostTier.PREMIUM,
] as const

export interface AdQuote {
  placement: PaidAdPlacement
  adPlan: AdPlan
  boostTier: AdBoostTier
  durationDays: number
  placementMultiplier: number
  boostMultiplier: number
  pricePi: number
  priorityWeight: number
  estimatedImpressionsMin: number
  estimatedImpressionsMax: number
}

function roundPi(value: number): number {
  return Math.round(value * 10000) / 10000
}

export function getPlacementMultiplier(
  settings: AdSettingsDTO,
  placement: PaidAdPlacement,
): number {
  switch (placement) {
    case PaidAdPlacement.TOP_BANNER:
      return Math.max(0.1, settings.topBannerMultiplier || 1.6)
    case PaidAdPlacement.EXPLORE_FEED:
      return Math.max(0.1, settings.exploreFeedMultiplier || 1.25)
    case PaidAdPlacement.HOME_SIDEBAR:
    default:
      return 1
  }
}

export function getBoostMultiplier(
  settings: AdSettingsDTO,
  boostTier: AdBoostTier,
): number {
  switch (boostTier) {
    case AdBoostTier.PREMIUM:
      return Math.max(1, settings.premiumBoostMultiplier || 2.2)
    case AdBoostTier.BOOSTED:
      return Math.max(1, settings.boostMultiplier || 1.5)
    case AdBoostTier.STANDARD:
    default:
      return 1
  }
}

export function getPlacementReachFactor(placement: PaidAdPlacement): number {
  switch (placement) {
    case PaidAdPlacement.TOP_BANNER:
      return 1.65
    case PaidAdPlacement.EXPLORE_FEED:
      return 1.25
    case PaidAdPlacement.HOME_SIDEBAR:
    default:
      return 1.0
  }
}

export function adPlanPrice(settings: AdSettingsDTO, plan: AdPlan): number {
  return plan === AdPlan.WEEKLY ? settings.sidebarWeeklyPricePi : settings.sidebarMonthlyPricePi
}

export function adPlanDurationDays(settings: AdSettingsDTO, plan: AdPlan): number {
  return plan === AdPlan.WEEKLY ? 7 : settings.defaultDurationDays
}

export function computeAdQuote(
  settings: AdSettingsDTO,
  placement: PaidAdPlacement,
  adPlan: AdPlan,
  boostTier: AdBoostTier = AdBoostTier.STANDARD,
): AdQuote {
  const basePrice = adPlanPrice(settings, adPlan)
  const durationDays = adPlanDurationDays(settings, adPlan)
  const placementMultiplier = getPlacementMultiplier(settings, placement)
  const boostMultiplier = getBoostMultiplier(settings, boostTier)
  const pricePi = roundPi(basePrice * placementMultiplier * boostMultiplier)
  const reachFactor = getPlacementReachFactor(placement)
  const priorityWeight = Math.max(50, Math.round(100 * boostMultiplier))

  const baseDaily = Math.max(50, settings.dailyEstimatedImpressions || 300)
  const midpoint = Math.round(baseDaily * durationDays * reachFactor * boostMultiplier)
  const estimatedImpressionsMin = Math.max(100, Math.round((midpoint * 0.8) / 50) * 50)
  const estimatedImpressionsMax = Math.max(
    estimatedImpressionsMin + 100,
    Math.round((midpoint * 1.2) / 50) * 50,
  )

  return {
    placement,
    adPlan,
    boostTier,
    durationDays,
    placementMultiplier,
    boostMultiplier,
    pricePi,
    priorityWeight,
    estimatedImpressionsMin,
    estimatedImpressionsMax,
  }
}

export function formatPricePi(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(2).replace(/\.?0+$/, '')
}

/**
 * Weighted random ordering without replacement (Efraimidis-Spirakis key method).
 * Higher priorityWeight (from higher spend / boost tier) increases probability of appearing earlier.
 */
export function pickWeightedAdOrder<T extends { priorityWeight?: number | null }>(
  ads: T[],
  limit: number,
  rng: () => number = Math.random,
): T[] {
  if (ads.length <= 1) return ads.slice(0, limit)
  const keyed = ads.map((ad) => {
    const w = Math.max(1, Number(ad.priorityWeight ?? 100))
    const u = Math.max(1e-9, Math.min(0.999999, rng()))
    const score = Math.pow(u, 1 / w)
    return { ad, score }
  })
  keyed.sort((a, b) => b.score - a.score)
  return keyed.slice(0, Math.max(0, limit)).map((entry) => entry.ad)
}
