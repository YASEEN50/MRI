import { NextRequest } from 'next/server'
import { ok, serverError, fail } from '@/lib/api-response'
import { prisma } from '@/lib/prisma'
import { getAvailableSlots } from '@/lib/appointments/booking'
import { parseDateOnly } from '@/lib/appointments/slots'

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id: facilityId } = await params
    const date = req.nextUrl.searchParams.get('date') ?? ''

    if (!parseDateOnly(date)) {
      return fail('تاريخ غير صالح (YYYY-MM-DD)', { code: 'BAD_REQUEST', status: 400 })
    }

    const facility = await prisma.facilityProfile.findFirst({
      where: { id: facilityId, deletedAt: null, approvalStatus: 'APPROVED' },
      select: { id: true },
    })
    if (!facility) return fail('المنشأة غير متاحة', { code: 'BAD_REQUEST', status: 400 })

    const slots = await getAvailableSlots({ date, facilityId })
    return ok(slots)
  } catch (err) {
    console.error('[GET /api/facilities/[id]/slots]', err)
    return serverError()
  }
}
