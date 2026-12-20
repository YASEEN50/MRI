import { NextRequest } from 'next/server'
import { InstantConsultStatus, Role } from '@prisma/client'
import { requirePatientAuth } from '@/infrastructure/auth/providers/role-guard'
import { ok, fromAppError, serverError, fail } from '@/lib/api-response'
import { prisma } from '@/lib/prisma'

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const auth = await requirePatientAuth()
    if (!auth.success) return fromAppError(auth.error)

    const { id } = await params

    const profile = await prisma.clientProfile.findUnique({
      where: { userId: auth.context.userId },
      select: { id: true },
    })
    if (!profile) return fail('الملف الشخصي غير موجود', { code: 'NOT_FOUND', status: 404 })

    const consult = await prisma.instantConsultRequest.findFirst({
      where: { id, clientId: profile.id },
      include: {
        review: { select: { id: true } },
        doctor: { select: { id: true, firstName: true, lastName: true } },
      },
    })
    if (!consult) return fail('الاستشارة غير موجودة', { code: 'NOT_FOUND', status: 404 })

    const doctorName = consult.doctor
      ? `د. ${consult.doctor.firstName} ${consult.doctor.lastName}`
      : null

    return ok({
      id: consult.id,
      status: consult.status,
      doctorId: consult.doctorId,
      doctor: doctorName,
      hasReview: !!consult.review,
      canReview:
        consult.status === InstantConsultStatus.COMPLETED &&
        !!consult.doctorId &&
        !consult.review,
    })
  } catch (err) {
    console.error('[GET /api/instant-consult/[id]/rating]', err)
    return serverError()
  }
}
