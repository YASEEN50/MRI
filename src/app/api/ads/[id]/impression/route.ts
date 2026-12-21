import { NextRequest } from 'next/server'
import { PaidAdStatus } from '@prisma/client'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { ok, fail } from '@/lib/api-response'

const IdSchema = z.string().uuid()

export async function POST(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params
  if (!IdSchema.safeParse(id).success) {
    return fail('Invalid ad id', { code: 'BAD_REQUEST', status: 400 })
  }

  try {
    const updated = await prisma.paidAdvertisement.updateMany({
      where: { id, status: PaidAdStatus.ACTIVE },
      data: { impressionCount: { increment: 1 } },
    })
    return ok({ counted: updated.count > 0 })
  } catch {
    return ok({ counted: false })
  }
}
