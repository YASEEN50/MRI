import { NextRequest } from 'next/server'
import { Role } from '@prisma/client'
import { z } from 'zod'
import { requireAuth } from '@/infrastructure/auth/providers/role-guard'
import { prisma } from '@/lib/prisma'
import { badRequest, fromAppError, notFound, ok, serverError } from '@/lib/api-response'

export const runtime = 'nodejs'

const DoctorSettingsSchema = z.object({
  specialization: z.string().trim().min(2).max(120).optional(),
  subSpecialization: z.string().trim().max(120).nullable().optional(),
  yearsOfExperience: z.number().int().min(0).max(70).optional(),
  bio: z.string().trim().max(1500).nullable().optional(),
  phone: z.string().trim().max(30).nullable().optional(),
  languages: z.array(z.string().trim().min(2).max(10)).min(1).max(8).optional(),
  country: z.string().trim().min(2).max(5),
  city: z.string().trim().min(1).max(120),
  address: z.string().trim().max(300).nullable().optional(),
  consultationFee: z.number().positive().max(1_000_000).nullable().optional(),
})

export async function GET() {
  try {
    const auth = await requireAuth({ roles: [Role.DOCTOR] })
    if (!auth.success) return fromAppError(auth.error)

    const profile = await prisma.doctorProfile.findUnique({
      where: { userId: auth.context.userId },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        specialization: true,
        subSpecialization: true,
        yearsOfExperience: true,
        bio: true,
        phone: true,
        languages: true,
        country: true,
        city: true,
        address: true,
        consultationFee: true,
        licenseNumber: true,
        approvalStatus: true,
        piBalance: true,
      },
    })
    if (!profile) return notFound('ملف الطبيب غير موجود')

    return ok({
      ...profile,
      consultationFee: profile.consultationFee ? Number(profile.consultationFee) : null,
      piBalance: Number(profile.piBalance),
    })
  } catch (err) {
    console.error('[GET /api/doctor/settings]', err)
    return serverError()
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const auth = await requireAuth({ roles: [Role.DOCTOR] })
    if (!auth.success) return fromAppError(auth.error)

    const body = await req.json().catch(() => null)
    const parsed = DoctorSettingsSchema.safeParse(body)
    if (!parsed.success) {
      return badRequest('يرجى التحقق من الحقول المدخلة (الدولة والمدينة مطلوبة)')
    }

    const existing = await prisma.doctorProfile.findUnique({
      where: { userId: auth.context.userId },
      select: { id: true },
    })
    if (!existing) return notFound('ملف الطبيب غير موجود')

    const d = parsed.data
    const updated = await prisma.doctorProfile.update({
      where: { userId: auth.context.userId },
      data: {
        ...(d.specialization !== undefined ? { specialization: d.specialization } : {}),
        ...(d.subSpecialization !== undefined
          ? { subSpecialization: d.subSpecialization || null }
          : {}),
        ...(d.yearsOfExperience !== undefined ? { yearsOfExperience: d.yearsOfExperience } : {}),
        ...(d.bio !== undefined ? { bio: d.bio || null } : {}),
        ...(d.phone !== undefined ? { phone: d.phone || null } : {}),
        ...(d.languages !== undefined ? { languages: d.languages } : {}),
        country: d.country.toUpperCase(),
        city: d.city,
        ...(d.address !== undefined ? { address: d.address || null } : {}),
        ...(d.consultationFee !== undefined ? { consultationFee: d.consultationFee } : {}),
      },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        specialization: true,
        subSpecialization: true,
        yearsOfExperience: true,
        bio: true,
        phone: true,
        languages: true,
        country: true,
        city: true,
        address: true,
        consultationFee: true,
      },
    })

    return ok({
      message: 'تم حفظ إعدادات العيادة والموقع بنجاح',
      profile: {
        ...updated,
        consultationFee: updated.consultationFee ? Number(updated.consultationFee) : null,
      },
    })
  } catch (err) {
    console.error('[PATCH /api/doctor/settings]', err)
    return serverError()
  }
}
