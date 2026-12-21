import { PaidAdPlacement, PaidAdStatus } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { pickWeightedAdOrder } from '@/lib/ads/pricing'
import { isSafeAdMediaKey } from '@/lib/ads/media'
import { getStorageProvider } from '@/infrastructure/storage/storage.factory'
import { deleteFile } from '@/lib/storage/r2-client'
import { unlink } from 'fs/promises'
import { join } from 'path'

export const publicAdSelect = {
  id: true,
  title: true,
  description: true,
  imageUrl: true,
  mediaType: true,
  videoUrl: true,
  posterUrl: true,
  bannerTheme: true,
  linkUrl: true,
  advertiserName: true,
  placement: true,
  boostTier: true,
  priorityWeight: true,
  impressionCount: true,
  clickCount: true,
} as const

export async function getActiveAdsByPlacement(
  placement: PaidAdPlacement,
  limit = 3,
) {
  const now = new Date()
  const safeLimit = Math.max(1, Math.min(12, limit))
  const poolSize = Math.max(safeLimit * 3, 18)

  const candidates = await prisma.paidAdvertisement.findMany({
    where: {
      placement,
      status: PaidAdStatus.ACTIVE,
      AND: [
        { OR: [{ startsAt: null }, { startsAt: { lte: now } }] },
        { OR: [{ endsAt: null }, { endsAt: { gte: now } }] },
      ],
    },
    orderBy: [{ priorityWeight: 'desc' }, { sortOrder: 'asc' }, { createdAt: 'desc' }],
    take: poolSize,
    select: publicAdSelect,
  })

  return pickWeightedAdOrder(candidates, safeLimit)
}

export type PublicAdItem = Awaited<ReturnType<typeof getActiveAdsByPlacement>>[number]

export async function safeDeleteAdMedia(mediaKey: string | null | undefined): Promise<void> {
  if (!isSafeAdMediaKey(mediaKey)) return
  try {
    if (getStorageProvider() === 'r2') {
      await deleteFile(mediaKey!)
      return
    }
    const localPath = join(process.cwd(), '.local-storage', mediaKey!)
    await unlink(localPath).catch(() => {})
  } catch (err) {
    console.error('[safeDeleteAdMedia]', err)
  }
}
