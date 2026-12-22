import { NextRequest } from 'next/server'
import { ApprovalStatus, Role } from '@prisma/client'
import { z } from 'zod'
import { requireAuth } from '@/infrastructure/auth/providers/role-guard'
import { prisma } from '@/lib/prisma'
import {
  badRequest,
  created,
  fromAppError,
  fromZodError,
  notFound,
  ok,
  serverError,
} from '@/lib/api-response'
import { isDiagnosticFacilityType } from '@/lib/labs/orders'

export const runtime = 'nodejs'

const AddPartnerSchema = z.object({
  labFacilityId: z.string().uuid(),
  notes: z.string().trim().max(500).optional(),
})

export async function GET() {
  try {
    const auth = await requireAuth({ roles: [Role.DOCTOR] })
    if (!auth.success) return fromAppError(auth.error)

    const doctor = await prisma.doctorProfile.findUnique({
      where: { userId: auth.context.userId },
      select: { id: true },
    })
    if (!doctor) return ok([])

    const partners = await prisma.labPartner.findMany({
      where: { doctorId: doctor.id },
      orderBy: { createdAt: 'desc' },
      include: {
        labFacility: {
          select: {
            id: true,
            name: true,
            type: true,
            country: true,
            city: true,
            address: true,
            phone: true,
            approvalStatus: true,
          },
        },
      },
    })

    return ok(partners)
  } catch (err) {
    console.error('[GET /api/labs/partners]', err)
    return serverError()
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAuth({ roles: [Role.DOCTOR], requireApproved: true })
    if (!auth.success) return fromAppError(auth.error)

    const body = await req.json().catch(() => null)
    if (body === null) return badRequest('Invalid JSON')
    const parsed = AddPartnerSchema.safeParse(body)
    if (!parsed.success) return fromZodError(parsed.error)

    const doctor = await prisma.doctorProfile.findUnique({
      where: { userId: auth.context.userId },
      select: { id: true },
    })
    if (!doctor) return notFound('Doctor profile not found')

    const facility = await prisma.facilityProfile.findFirst({
      where: {
        id: parsed.data.labFacilityId,
        deletedAt: null,
        approvalStatus: ApprovalStatus.APPROVED,
      },
      select: { id: true, type: true },
    })
    if (!facility) return notFound('Facility not found or not approved')
    if (!isDiagnosticFacilityType(facility.type)) {
      return badRequest('Facility does not accept lab orders')
    }

    const partner = await prisma.labPartner.upsert({
      where: {
        doctorId_labFacilityId: {
          doctorId: doctor.id,
          labFacilityId: facility.id,
        },
      },
      update: {
        notes: parsed.data.notes ?? null,
      },
      create: {
        doctorId: doctor.id,
        labFacilityId: facility.id,
        notes: parsed.data.notes ?? null,
      },
    })

    return created(partner)
  } catch (err) {
    console.error('[POST /api/labs/partners]', err)
    return serverError()
  }
}
