import { NextRequest } from 'next/server'
import { PaidAdStatus } from '@prisma/client'
import { z } from 'zod'
import { requireAdminPermission, ADMIN_PERMISSION_KEYS } from '@/lib/admin/permissions'
import { prisma } from '@/lib/prisma'
import { ok, fromAppError, serverError, fail } from '@/lib/api-response'
import { safeDeleteAdMedia } from '@/lib/ads/ads-server'
import { rejectPaidAdWithRefund, retryPaidAdRefund } from '@/lib/payment/paid-ad-refund'

const ReviewSchema = z.object({
  id: z.string().uuid(),
  action: z.enum(['approve', 'reject', 'pause', 'resume', 'delete', 'retry_refund']),
  rejectionReason: z.string().min(5).max(500).optional(),
  durationDays: z.number().int().min(1).max(365).optional(),
  pricePi: z.number().min(0).optional(),
})

export async function GET() {
  try {
    const auth = await requireAdminPermission(ADMIN_PERMISSION_KEYS.canModerateContent)
    if (!auth.success) return fromAppError(auth.error)

    const ads = await prisma.paidAdvertisement.findMany({
      orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
      take: 100,
    })

    return ok(
      ads.map((ad) => ({
        ...ad,
        pricePi: ad.pricePi != null ? Number(ad.pricePi) : null,
        refundAmount: ad.refundAmount != null ? Number(ad.refundAmount) : null,
        refundedAt: ad.refundedAt?.toISOString() ?? null,
        paidAt: ad.paidAt?.toISOString() ?? null,
        startsAt: ad.startsAt?.toISOString() ?? null,
        endsAt: ad.endsAt?.toISOString() ?? null,
        createdAt: ad.createdAt.toISOString(),
        updatedAt: ad.updatedAt.toISOString(),
      })),
    )
  } catch (err) {
    console.error('[GET /api/admin/ads]', err)
    return serverError()
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAdminPermission(ADMIN_PERMISSION_KEYS.canModerateContent)
    if (!auth.success) return fromAppError(auth.error)

    const body = await req.json()
    const parsed = ReviewSchema.safeParse(body)
    if (!parsed.success) return fail('بيانات غير صحيحة', { code: 'BAD_REQUEST', status: 400 })

    if (parsed.data.action === 'reject' && !parsed.data.rejectionReason?.trim()) {
      return fail('يجب كتابة سبب الرفض', { code: 'BAD_REQUEST', status: 400 })
    }

    const existing = await prisma.paidAdvertisement.findUnique({ where: { id: parsed.data.id } })
    if (!existing) return fail('الإعلان غير موجود', { code: 'NOT_FOUND', status: 404 })

    const now = new Date()
    const durationDays = parsed.data.durationDays ?? existing.durationDays ?? 30
    const pricePi = parsed.data.pricePi ?? (existing.pricePi != null ? Number(existing.pricePi) : undefined)

    if (parsed.data.action === 'approve') {
      if (existing.status !== PaidAdStatus.PENDING_REVIEW) {
        return fail('الإعلان ليس بانتظار المراجعة', { code: 'CONFLICT', status: 409 })
      }
      if (!existing.paidAt) {
        return fail('لم يتم دفع هذا الإعلان بعد', { code: 'BAD_REQUEST', status: 400 })
      }

      const endsAt = new Date(now)
      endsAt.setDate(endsAt.getDate() + durationDays)

      const ad = await prisma.paidAdvertisement.update({
        where: { id: parsed.data.id },
        data: {
          status: PaidAdStatus.ACTIVE,
          startsAt: now,
          endsAt,
          durationDays,
          pricePi: pricePi ?? existing.pricePi,
          reviewedBy: auth.context.userId,
          reviewedAt: now,
          rejectionReason: null,
        },
      })
      return ok({ id: ad.id, status: ad.status })
    }

    if (parsed.data.action === 'resume') {
      if (existing.status !== PaidAdStatus.PAUSED) {
        return fail('الإعلان ليس متوقفاً مؤقتاً', { code: 'CONFLICT', status: 409 })
      }
      const ad = await prisma.paidAdvertisement.update({
        where: { id: parsed.data.id },
        data: { status: PaidAdStatus.ACTIVE },
      })
      return ok({ id: ad.id, status: ad.status })
    }

    if (parsed.data.action === 'reject') {
      // Owner decision 2026-12-23: a rejected paid ad refunds its owner
      // in full automatically, with no platform fee deducted.
      const result = await rejectPaidAdWithRefund(
        parsed.data.id,
        auth.context.userId,
        parsed.data.rejectionReason as string,
      )
      if (!result.rejected) {
        return fail(result.error ?? 'تعذر رفض الإعلان', { code: 'CONFLICT', status: 409 })
      }
      return ok({
        id: parsed.data.id,
        status: PaidAdStatus.REJECTED,
        refundStatus: result.refundStatus,
        refundAmount: result.amount ?? null,
        refundWalletMode: result.walletMode ?? null,
        refundError: result.error ?? null,
      })
    }

    if (parsed.data.action === 'retry_refund') {
      const result = await retryPaidAdRefund(parsed.data.id)
      if (!result.rejected) {
        return fail(result.error ?? 'تعذرت إعادة مبلغ الإعلان', { code: 'CONFLICT', status: 409 })
      }
      return ok({
        id: parsed.data.id,
        status: PaidAdStatus.REJECTED,
        refundStatus: result.refundStatus,
        refundAmount: result.amount ?? null,
        refundWalletMode: result.walletMode ?? null,
        refundError: result.error ?? null,
      })
    }

    if (parsed.data.action === 'delete') {
      await prisma.paidAdvertisement.delete({ where: { id: parsed.data.id } })
      await safeDeleteAdMedia(existing.mediaKey)
      return ok({ id: parsed.data.id, deleted: true })
    }

    const ad = await prisma.paidAdvertisement.update({
      where: { id: parsed.data.id },
      data: { status: PaidAdStatus.PAUSED },
    })
    return ok({ id: ad.id, status: ad.status })
  } catch (err) {
    console.error('[POST /api/admin/ads]', err)
    return serverError()
  }
}
