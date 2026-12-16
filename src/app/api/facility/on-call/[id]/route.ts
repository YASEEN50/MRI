import { NextRequest } from 'next/server'
import { z } from 'zod'
import { OnCallShiftType } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { ok, fromAppError, serverError, fromZodError } from '@/lib/api-response'
import { NotFoundError } from '@/core/errors'
import { requireFacilityProfile } from '@/lib/facility/require-facility-profile'

const PatchSchema = z.object({
  isPublished: z.boolean().optional(),
  notes: z.string().max(500).optional().nullable(),
  shiftType: z.nativeEnum(OnCallShiftType).optional(),
})

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const auth = await requireFacilityProfile()
    if (!auth.success) return fromAppError(auth.error)

    const { id } = await params
    const shift = await prisma.onCallShift.findFirst({
      where: { id, facilityId: auth.facilityId },
    })
    if (!shift) return fromAppError(new NotFoundError('المناوبة غير موجودة'))

    const parsed = PatchSchema.safeParse(await req.json())
    if (!parsed.success) return fromZodError(parsed.error)

    const updated = await prisma.onCallShift.update({
      where: { id },
      data: {
        ...(parsed.data.isPublished !== undefined && { isPublished: parsed.data.isPublished }),
        ...(parsed.data.notes !== undefined && { notes: parsed.data.notes }),
        ...(parsed.data.shiftType !== undefined && { shiftType: parsed.data.shiftType }),
      },
    })

    return ok({ id: updated.id, isPublished: updated.isPublished })
  } catch (err) {
    console.error('[PATCH /api/facility/on-call/[id]]', err)
    return serverError()
  }
}

export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const auth = await requireFacilityProfile()
    if (!auth.success) return fromAppError(auth.error)

    const { id } = await params
    const shift = await prisma.onCallShift.findFirst({
      where: { id, facilityId: auth.facilityId },
    })
    if (!shift) return fromAppError(new NotFoundError('المناوبة غير موجودة'))

    await prisma.onCallShift.delete({ where: { id } })
    return ok({ deleted: true })
  } catch (err) {
    console.error('[DELETE /api/facility/on-call/[id]]', err)
    return serverError()
  }
}
