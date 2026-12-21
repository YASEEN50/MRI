import { prisma } from '@/lib/prisma'

export interface AdSettingsDTO {
  id: string | null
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

const DEFAULTS: AdSettingsDTO = {
  id: null,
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

export async function getAdSettings(): Promise<AdSettingsDTO> {
  const row = await prisma.adSettings.findFirst({ orderBy: { createdAt: 'desc' } })
  if (!row) return { ...DEFAULTS }
  return {
    id: row.id,
    sidebarWeeklyPricePi: Number(row.sidebarWeeklyPricePi),
    sidebarMonthlyPricePi: Number(row.sidebarMonthlyPricePi),
    defaultDurationDays: row.defaultDurationDays,
    isAcceptingRequests: row.isAcceptingRequests,
    topBannerMultiplier: Number(row.topBannerMultiplier ?? DEFAULTS.topBannerMultiplier),
    exploreFeedMultiplier: Number(row.exploreFeedMultiplier ?? DEFAULTS.exploreFeedMultiplier),
    boostMultiplier: Number(row.boostMultiplier ?? DEFAULTS.boostMultiplier),
    premiumBoostMultiplier: Number(row.premiumBoostMultiplier ?? DEFAULTS.premiumBoostMultiplier),
    topBannerRotationSec: row.topBannerRotationSec ?? DEFAULTS.topBannerRotationSec,
    dailyEstimatedImpressions: row.dailyEstimatedImpressions ?? DEFAULTS.dailyEstimatedImpressions,
  }
}

export async function getAdSettingsOrDefaults(): Promise<AdSettingsDTO> {
  return getAdSettings()
}
