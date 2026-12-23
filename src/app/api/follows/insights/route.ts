import { Role } from '@prisma/client'
import { requireAuth } from '@/infrastructure/auth/providers/role-guard'
import { ok, fromAppError, serverError, fail } from '@/lib/api-response'
import { prisma } from '@/lib/prisma'
import { getFollowerInsights } from '@/lib/follows/service'

/**
 * Aggregate-only follower insights for the signed-in doctor/facility.
 * Follower identities are never exposed.
 */
export async function GET() {
  try {
    const auth = await requireAuth({ roles: [Role.DOCTOR, Role.FACILITY] })
    if (!auth.success) return fromAppError(auth.error)

    if (auth.context.role === Role.DOCTOR) {
      const doctor = await prisma.doctorProfile.findUnique({
        where: { userId: auth.context.userId },
        select: { id: true },
      })
      if (!doctor) return fail('ملف الطبيب غير موجود', { code: 'NOT_FOUND', status: 404 })
      return ok(await getFollowerInsights('DOCTOR', doctor.id))
    }

    const facility = await prisma.facilityProfile.findUnique({
      where: { userId: auth.context.userId },
      select: { id: true },
    })
    if (!facility) return fail('ملف المنشأة غير موجود', { code: 'NOT_FOUND', status: 404 })
    return ok(await getFollowerInsights('FACILITY', facility.id))
  } catch (err) {
    console.error('[GET /api/follows/insights]', err)
    return serverError()
  }
}
