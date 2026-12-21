import { NextRequest } from 'next/server'
import { z } from 'zod'
import { AdBoostTier, AdMediaType, AdPlan, PaidAdPlacement, PaidAdStatus } from '@prisma/client'
import { requireAuth } from '@/infrastructure/auth/providers/role-guard'
import { prisma } from '@/lib/prisma'
import { created, fromAppError, serverError, fail } from '@/lib/api-response'
import { getAdSettings } from '@/lib/ads/settings'
import { computeAdQuote } from '@/lib/ads/pricing'
import { AD_BANNER_THEMES, isSafeAdMediaKey, isValidAdMediaUrl, sanitizeBannerTheme } from '@/lib/ads/media'

const RequestSchema = z.object({
  title: z.string().min(3).max(120),
  description: z.string().max(500).optional(),
  linkUrl: z.string().url().max(500),
  advertiserName: z.string().min(2).max(120),
  advertiserEmail: z.string().email().max(200),
  advertiserPhone: z.string().max(30).optional(),
  imageUrl: z.string().max(500).optional(),
  videoUrl: z.string().max(500).optional(),
  posterUrl: z.string().max(500).optional(),
  mediaKey: z.string().max(300).optional(),
  mediaType: z.nativeEnum(AdMediaType).optional(),
  placement: z.nativeEnum(PaidAdPlacement).default(PaidAdPlacement.HOME_SIDEBAR),
  adPlan: z.nativeEnum(AdPlan).default(AdPlan.MONTHLY),
  boostTier: z.nativeEnum(AdBoostTier).default(AdBoostTier.STANDARD),
  bannerTheme: z.enum(AD_BANNER_THEMES).optional(),
})

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAuth()
    if (!auth.success) return fromAppError(auth.error)

    const body = await req.json()
    const parsed = RequestSchema.safeParse(body)
    if (!parsed.success) {
      return fail('يرجى التحقق من البيانات المدخلة', { code: 'BAD_REQUEST', status: 400 })
    }

    const data = parsed.data
    const linkParsed = new URL(data.linkUrl)
    if (linkParsed.protocol !== 'http:' && linkParsed.protocol !== 'https:') {
      return fail('رابط الإعلان يجب أن يبدأ بـ http:// أو https://', { code: 'BAD_REQUEST', status: 400 })
    }

    const cleanImageUrl = data.imageUrl?.trim() || undefined
    const cleanVideoUrl = data.videoUrl?.trim() || undefined
    const cleanPosterUrl = data.posterUrl?.trim() || undefined
    const cleanMediaKey = data.mediaKey?.trim() || undefined

    if (cleanImageUrl && !isValidAdMediaUrl(cleanImageUrl)) {
      return fail('رابط صورة الإعلان غير صالح', { code: 'BAD_REQUEST', status: 400 })
    }
    if (cleanVideoUrl && !isValidAdMediaUrl(cleanVideoUrl)) {
      return fail('رابط فيديو الإعلان غير صالح', { code: 'BAD_REQUEST', status: 400 })
    }
    if (cleanPosterUrl && !isValidAdMediaUrl(cleanPosterUrl)) {
      return fail('رابط صورة غلاف الفيديو غير صالح', { code: 'BAD_REQUEST', status: 400 })
    }
    if (cleanMediaKey && !isSafeAdMediaKey(cleanMediaKey)) {
      return fail('مفتاح ملف الوسائط غير صالح', { code: 'BAD_REQUEST', status: 400 })
    }

    let resolvedMediaType: AdMediaType = AdMediaType.NONE
    if (cleanVideoUrl) {
      resolvedMediaType = AdMediaType.VIDEO
    } else if (cleanImageUrl) {
      resolvedMediaType = AdMediaType.IMAGE
    }

    const settings = await getAdSettings()
    if (!settings.isAcceptingRequests) {
      return fail('استقبال طلبات الإعلان متوقف حالياً', { code: 'BAD_REQUEST', status: 400 })
    }

    const quote = computeAdQuote(settings, data.placement, data.adPlan, data.boostTier)

    const ad = await prisma.paidAdvertisement.create({
      data: {
        title: data.title.trim(),
        description: data.description?.trim() || undefined,
        linkUrl: data.linkUrl.trim(),
        advertiserName: data.advertiserName.trim(),
        advertiserEmail: data.advertiserEmail.trim(),
        advertiserPhone: data.advertiserPhone?.trim() || undefined,
        imageUrl: cleanImageUrl,
        videoUrl: cleanVideoUrl,
        posterUrl: cleanPosterUrl,
        mediaKey: cleanMediaKey,
        mediaType: resolvedMediaType,
        bannerTheme: sanitizeBannerTheme(data.bannerTheme),
        placement: data.placement,
        adPlan: data.adPlan,
        boostTier: data.boostTier,
        priorityWeight: quote.priorityWeight,
        status: PaidAdStatus.PENDING_PAYMENT,
        pricePi: quote.pricePi,
        durationDays: quote.durationDays,
        requesterUserId: auth.context.userId,
      },
    })

    return created({
      id: ad.id,
      pricePi: quote.pricePi,
      durationDays: quote.durationDays,
      adPlan: ad.adPlan,
      placement: ad.placement,
      boostTier: ad.boostTier,
      estimatedImpressionsMin: quote.estimatedImpressionsMin,
      estimatedImpressionsMax: quote.estimatedImpressionsMax,
      message: 'تم إنشاء الطلب — أكمل الدفع بـ Pi',
    })
  } catch (err) {
    console.error('[POST /api/ads/request]', err)
    return serverError()
  }
}
