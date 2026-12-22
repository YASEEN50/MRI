import { NextRequest } from 'next/server'
import { Role } from '@prisma/client'
import { requireAuth } from '@/infrastructure/auth/providers/role-guard'
import { ok, serverError, fail } from '@/lib/api-response'
import { prisma } from '@/lib/prisma'
import { getAvailableSlots } from '@/lib/appointments/booking'
import { parseDateOnly } from '@/lib/appointments/slots'
import { doctorHasActivePremioByProfileId } from '@/lib/premio/active-premio'

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id: doctorId } = await params
    const date = req.nextUrl.searchParams.get('date') ?? ''

    if (!parseDateOnly(date)) {
      return fail('تاريخ غير صالح (YYYY-MM-DD)', { code: 'BAD_REQUEST', status: 400 })
    }

    const doctor = await prisma.doctorProfile.findFirst({
      where: {
        id: doctorId,
        deletedAt: null,
        approvalStatus: 'APPROVED',
        user: { isActive: true },
      },
      select: { id: true, userId: true },
    })
    if (!doctor) return fail('الطبيب غير متاح', { code: 'BAD_REQUEST', status: 400 })

    let isOwnerSelfPreview = false
    const auth = await requireAuth().catch(() => null)
    if (auth?.success && auth.context.userId === doctor.userId) {
      const realUser = await prisma.user.findUnique({
        where: { id: auth.context.userId },
        select: { role: true },
      })
      isOwnerSelfPreview = realUser?.role === Role.OWNER
    }

    if (!isOwnerSelfPreview) {
      const listed = await doctorHasActivePremioByProfileId(doctorId)
      if (!listed) return fail('الطبيب غير متاح للحجز حالياً', { code: 'BAD_REQUEST', status: 400 })
    }

    const slots = await getAvailableSlots({ date, doctorId })
    return ok(slots)
  } catch (err) {
    console.error('[GET /api/doctors/[id]/slots]', err)
    return serverError()
  }
}
