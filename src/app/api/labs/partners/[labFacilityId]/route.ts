import { NextRequest } from 'next/server'
import { Role } from '@prisma/client'
import { requireAuth } from '@/infrastructure/auth/providers/role-guard'
import { prisma } from '@/lib/prisma'
import { fromAppError, ok, serverError } from '@/lib/api-response'

export const runtime = 'nodejs'

export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ labFacilityId: string }> },
) {
  try {
    const auth = await requireAuth({ roles: [Role.DOCTOR] })
    if (!auth.success) return fromAppError(auth.error)

    const doctor = await prisma.doctorProfile.findUnique({
      where: { userId: auth.context.userId },
      select: { id: true },
    })
    if (!doctor) return ok({ removed: false })

    const { labFacilityId } = await params
    await prisma.labPartner.deleteMany({
      where: { doctorId: doctor.id, labFacilityId },
    })

    return ok({ removed: true })
  } catch (err) {
    console.error('[DELETE /api/labs/partners/[labFacilityId]]', err)
    return serverError()
  }
}
