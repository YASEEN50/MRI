import { ok, serverError } from '@/lib/api-response'
import { getAdSettings } from '@/lib/ads/settings'

export async function GET() {
  try {
    const settings = await getAdSettings()
    return ok({
      sidebarWeeklyPricePi: settings.sidebarWeeklyPricePi,
      sidebarMonthlyPricePi: settings.sidebarMonthlyPricePi,
      defaultDurationDays: settings.defaultDurationDays,
      isAcceptingRequests: settings.isAcceptingRequests,
      topBannerMultiplier: settings.topBannerMultiplier,
      exploreFeedMultiplier: settings.exploreFeedMultiplier,
      boostMultiplier: settings.boostMultiplier,
      premiumBoostMultiplier: settings.premiumBoostMultiplier,
      topBannerRotationSec: settings.topBannerRotationSec,
      dailyEstimatedImpressions: settings.dailyEstimatedImpressions,
    })
  } catch (err) {
    console.error('[GET /api/ads/pricing]', err)
    return serverError()
  }
}
