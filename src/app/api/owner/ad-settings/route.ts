import { NextRequest } from 'next/server'
import { z } from 'zod'
import { requireOwnerAuth } from '@/infrastructure/auth/providers/role-guard'
import { ok, fromAppError, serverError, fail } from '@/lib/api-response'
import { prisma } from '@/lib/prisma'
import { getAdSettings } from '@/lib/ads/settings'

const Schema = z.object({
  sidebarWeeklyPricePi: z.number().min(0).max(100000),
  sidebarMonthlyPricePi: z.number().min(0).max(100000),
  defaultDurationDays: z.number().int().min(1).max(365),
  isAcceptingRequests: z.boolean(),
  topBannerMultiplier: z.number().min(0.5).max(10).default(1.6),
  exploreFeedMultiplier: z.number().min(0.5).max(10).default(1.25),
  boostMultiplier: z.number().min(1).max(10).default(1.5),
  premiumBoostMultiplier: z.number().min(1).max(15).default(2.2),
  topBannerRotationSec: z.number().int().min(4).max(30).default(7),
  dailyEstimatedImpressions: z.number().int().min(50).max(1000000).default(300),
})

export async function GET() {
  try {
    const auth = await requireOwnerAuth()
    if (!auth.success) return fromAppError(auth.error)
    return ok(await getAdSettings())
  } catch (err) {
    console.error('[GET /api/owner/ad-settings]', err)
    return serverError()
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await requireOwnerAuth()
    if (!auth.success) return fromAppError(auth.error)

    const body = await req.json()
    const parsed = Schema.safeParse(body)
    if (!parsed.success) return fail('بيانات غير صحيحة', { code: 'BAD_REQUEST', status: 400 })

    const payload = {
      ...parsed.data,
      premiumBoostMultiplier: Math.max(
        parsed.data.boostMultiplier,
        parsed.data.premiumBoostMultiplier,
      ),
    }

    const existing = await prisma.adSettings.findFirst({ orderBy: { createdAt: 'desc' } })
    const settings = existing
      ? await prisma.adSettings.update({
          where: { id: existing.id },
          data: { ...payload, updatedBy: auth.context.userId },
        })
      : await prisma.adSettings.create({
          data: { ...payload, updatedBy: auth.context.userId },
        })

    return ok({
      id: settings.id,
      sidebarWeeklyPricePi: Number(settings.sidebarWeeklyPricePi),
      sidebarMonthlyPricePi: Number(settings.sidebarMonthlyPricePi),
      defaultDurationDays: settings.defaultDurationDays,
      isAcceptingRequests: settings.isAcceptingRequests,
      topBannerMultiplier: Number(settings.topBannerMultiplier),
      exploreFeedMultiplier: Number(settings.exploreFeedMultiplier),
      boostMultiplier: Number(settings.boostMultiplier),
      premiumBoostMultiplier: Number(settings.premiumBoostMultiplier),
      topBannerRotationSec: settings.topBannerRotationSec,
      dailyEstimatedImpressions: settings.dailyEstimatedImpressions,
    })
  } catch (err) {
    console.error('[POST /api/owner/ad-settings]', err)
    return serverError()
  }
}
