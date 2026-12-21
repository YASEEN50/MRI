import { PaidAdPlacement } from '@prisma/client'
import { getActiveAdsByPlacement, type PublicAdItem } from '@/lib/ads/ads-server'

export async function getActiveHomeSidebarAds(limit = 3): Promise<PublicAdItem[]> {
  return getActiveAdsByPlacement(PaidAdPlacement.HOME_SIDEBAR, limit)
}

export async function getActiveTopBannerAds(limit = 5): Promise<PublicAdItem[]> {
  return getActiveAdsByPlacement(PaidAdPlacement.TOP_BANNER, limit)
}

export async function getActiveExploreFeedAds(limit = 2): Promise<PublicAdItem[]> {
  return getActiveAdsByPlacement(PaidAdPlacement.EXPLORE_FEED, limit)
}

export type HomeSidebarAd = PublicAdItem
