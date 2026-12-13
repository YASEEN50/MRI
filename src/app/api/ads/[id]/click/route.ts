import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'

function safeRedirectUrl(rawUrl: string | null | undefined, fallbackOrigin: string): string {
  if (!rawUrl) return fallbackOrigin
  try {
    const parsed = new URL(rawUrl, fallbackOrigin)
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString()
    }
  } catch {
    // invalid URL — fall back to site root
  }
  return fallbackOrigin
}

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params
  const fallback = process.env.NEXTAUTH_URL ?? 'http://localhost:3000'
  const ad = await prisma.paidAdvertisement.findUnique({
    where: { id },
    select: { linkUrl: true, status: true },
  })
  if (!ad || ad.status !== 'ACTIVE') {
    return NextResponse.redirect(new URL('/', fallback))
  }
  await prisma.paidAdvertisement.update({
    where: { id },
    data: { clickCount: { increment: 1 } },
  }).catch(() => {})
  return NextResponse.redirect(safeRedirectUrl(ad.linkUrl, fallback))
}
