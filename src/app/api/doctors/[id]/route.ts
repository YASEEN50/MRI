import { NextRequest } from 'next/server'
import { Role } from '@prisma/client'
import { getServerSession } from 'next-auth'
import { requireAuth } from '@/infrastructure/auth/providers/role-guard'
import { ok, fromAppError, serverError, fail } from '@/lib/api-response'
import { NotFoundError } from '@/core/errors'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import {
  canBypassPremioGating,
  doctorHasActivePremioByProfileId,
  expireStalePremios,
} from '@/lib/premio/active-premio'

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params
    await expireStalePremios()

    const doctor = await prisma.doctorProfile.findFirst({
      where: { id, deletedAt: null },
      include: {
        user: { select: { isActive: true } },
        credentials: true,
        availability: { where: { isActive: true }, orderBy: { dayOfWeek: 'asc' } },
      },
    })
    if (!doctor) return fromAppError(new NotFoundError(`الطبيب بالمعرف ${id} غير موجود`))

    const session = await getServerSession(authOptions)
    const role = session?.user?.role
    const isOwnProfile =
      role === Role.DOCTOR && session?.user?.id === doctor.userId

    if (
      !doctor.user.isActive &&
      !canBypassPremioGating(role) &&
      !isOwnProfile
    ) {
      return fromAppError(new NotFoundError(`الطبيب بالمعرف ${id} غير موجود`))
    }

    if (
      doctor.approvalStatus !== 'APPROVED' &&
      !canBypassPremioGating(role) &&
      !isOwnProfile
    ) {
      return fromAppError(new NotFoundError(`الطبيب بالمعرف ${id} غير موجود`))
    }

    if (
      !canBypassPremioGating(role) &&
      !isOwnProfile &&
      !(await doctorHasActivePremioByProfileId(id))
    ) {
      return fromAppError(new NotFoundError(`الطبيب بالمعرف ${id} غير موجود`))
    }

    return ok({
      id: doctor.id,
      fullName: `${doctor.firstName} ${doctor.lastName}`,
      firstName: doctor.firstName,
      lastName: doctor.lastName,
      specialization: doctor.specialization,
      yearsOfExperience: doctor.yearsOfExperience,
      city: doctor.city,
      country: doctor.country,
      consultationFee: doctor.consultationFee ? Number(doctor.consultationFee) : null,
      averageRating: Number(doctor.averageRating),
      totalReviews: doctor.totalReviews,
      licenseNumber: doctor.licenseNumber,
      licenseImageUrl: doctor.licenseImageUrl,
      approvalStatus: doctor.approvalStatus,
      bio: doctor.bio,
      languages: doctor.languages,
      phone: (doctor as any).phone,
      gender: doctor.gender,
      availabilities: doctor.availability?.map((a) => ({
        day:         a.dayOfWeek,
        startTime:   a.startTime,
        endTime:     a.endTime,
        slotMinutes: a.slotMinutes,
      })) ?? [],
      credentials: doctor.credentials.map((c) => ({
        id: c.id,
        title: c.title,
        institution: c.institution,
        country: c.country,
        year: c.year,
        documentUrl: c.documentUrl,
        isVerified: c.isVerified,
      })),
    })
  } catch (err) {
    console.error('[GET /api/doctors/[id]]', err)
    return serverError()
  }
}

export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params
    const auth = await requireAuth({ roles: [Role.DOCTOR] })
    if (!auth.success) return fromAppError(auth.error)

    const body = await req.json()
    const { firstName, lastName, specialization, yearsOfExperience, city, consultationFee, bio } = body

    const owned = await prisma.doctorProfile.findFirst({
      where: { id, userId: auth.context.userId, deletedAt: null },
      select: { id: true },
    })
    if (!owned) return fail('غير مصرح بتعديل هذا الملف', { code: 'FORBIDDEN', status: 403 })

    const updated = await prisma.doctorProfile.update({
      where: { id: owned.id },
      data: { firstName, lastName, specialization, yearsOfExperience, city, consultationFee, bio, updatedAt: new Date() },
      select: { id: true, firstName: true, lastName: true, specialization: true },
    })

    return ok(updated)
  } catch (err) {
    console.error('[PUT /api/doctors/[id]]', err)
    return serverError()
  }
}
