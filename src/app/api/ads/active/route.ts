import { NextRequest } from 'next/server'
import { PaidAdPlacement } from '@prisma/client'
import { getActiveAdsByPlacement } from '@/lib/ads/ads-server'
import { getAdSettings } from '@/lib/ads/settings'
import { ok, serverError } from '@/lib/api-response'

const ALLOWED_PLACEMENTS = new Set<string>(Object.values(PaidAdPlacement))

export async function GET(req: NextRequest) {
  try {
    const rawPlacement = req.nextUrl.searchParams.get('placement') ?? 'HOME_SIDEBAR'
    const placement = ALLOWED_PLACEMENTS.has(rawPlacement)
      ? (rawPlacement as PaidAdPlacement)
      : PaidAdPlacement.HOME_SIDEBAR

    const rawLimit = Number(req.nextUrl.searchParams.get('limit') ?? 3)
    const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(12, Math.floor(rawLimit))) : 3

    const [ads, settings] = await Promise.all([
      getActiveAdsByPlacement(placement, limit),
      placement === PaidAdPlacement.TOP_BANNER ? getAdSettings() : Promise.resolve(null),
    ])

    const response = ok(ads)
    if (settings) {
      response.headers.set('X-Ad-Rotation-Sec', String(Math.max(4, Math.min(30, settings.topBannerRotationSec || 7))))
    }
    return response
  } catch (err) {
    console.error('[GET /api/ads/active]', err)
    return serverError()
  }
}
