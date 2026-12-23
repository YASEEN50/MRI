import { NextRequest } from 'next/server'
import { requireAuth } from '@/infrastructure/auth/providers/role-guard'
import { prisma } from '@/lib/prisma'
import { ok, fromAppError, serverError } from '@/lib/api-response'

export async function GET(_req: NextRequest) {
  try {
    const auth = await requireAuth()
    if (!auth.success) return fromAppError(auth.error)
    const ads = await prisma.paidAdvertisement.findMany({
      where: { requesterUserId: auth.context.userId },
      orderBy: { createdAt: 'desc' },
      take: 20,
      select: {
        id: true, title: true, status: true, pricePi: true, paidAt: true,
        rejectionReason: true, refundStatus: true, refundAmount: true,
        refundedAt: true, refundFailureReason: true, createdAt: true,
      },
    })
    return ok(ads.map((ad) => ({
      ...ad,
      pricePi: ad.pricePi != null ? Number(ad.pricePi) : null,
      refundAmount: ad.refundAmount != null ? Number(ad.refundAmount) : null,
      paidAt: ad.paidAt?.toISOString() ?? null,
      refundedAt: ad.refundedAt?.toISOString() ?? null,
      createdAt: ad.createdAt.toISOString(),
    })))
  } catch (err) {
    console.error('[GET /api/ads/mine]', err)
    return serverError()
  }
}
