import { NextRequest } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { ok, fromAppError, serverError, fromZodError } from '@/lib/api-response'
import { NotFoundError } from '@/core/errors'
import { requireFacilityProfile } from '@/lib/facility/require-facility-profile'

const PatchSchema = z.object({
  role: z.string().max(100).optional().nullable(),
  isActive: z.boolean().optional(),
})

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ doctorId: string }> },
) {
  try {
    const auth = await requireFacilityProfile()
    if (!auth.success) return fromAppError(auth.error)

    const { doctorId } = await params
    const existing = await prisma.doctorFacility.findUnique({
      where: { doctorId_facilityId: { doctorId, facilityId: auth.facilityId } },
    })
    if (!existing) return fromAppError(new NotFoundError('الطبيب غير مرتبط بالمنشأة'))

    const parsed = PatchSchema.safeParse(await req.json())
    if (!parsed.success) return fromZodError(parsed.error)

    const updated = await prisma.doctorFacility.update({
      where: { id: existing.id },
      data: {
        ...(parsed.data.role !== undefined && { role: parsed.data.role || null }),
        ...(parsed.data.isActive !== undefined && { isActive: parsed.data.isActive }),
      },
    })

    return ok({
      doctorId: updated.doctorId,
      role: updated.role,
      isActive: updated.isActive,
    })
  } catch (err) {
    console.error('[PATCH /api/facility/doctors/[doctorId]]', err)
    return serverError()
  }
}

export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ doctorId: string }> },
) {
  try {
    const auth = await requireFacilityProfile()
    if (!auth.success) return fromAppError(auth.error)

    const { doctorId } = await params
    const existing = await prisma.doctorFacility.findUnique({
      where: { doctorId_facilityId: { doctorId, facilityId: auth.facilityId } },
    })
    if (!existing) return fromAppError(new NotFoundError('الطبيب غير مرتبط بالمنشأة'))

    await prisma.$transaction([
      prisma.departmentDoctorAssignment.deleteMany({
        where: {
          doctorId,
          department: { facilityId: auth.facilityId },
        },
      }),
      prisma.doctorFacility.delete({ where: { id: existing.id } }),
    ])

    return ok({ deleted: true })
  } catch (err) {
    console.error('[DELETE /api/facility/doctors/[doctorId]]', err)
    return serverError()
  }
}
