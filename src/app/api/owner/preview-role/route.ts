import { NextRequest } from 'next/server'
import { ApprovalStatus, DayOfWeek, FacilityType, Role } from '@prisma/client'
import { ensureClientProfile } from '@/lib/client/patient-access'
import { z } from 'zod'
import { requireAuth } from '@/infrastructure/auth/providers/role-guard'
import { prisma } from '@/lib/prisma'
import { badRequest, forbidden, ok, serverError, fromAppError } from '@/lib/api-response'

export const runtime = 'nodejs'

const PreviewRoleSchema = z.object({
  role: z.enum(['DOCTOR', 'FACILITY', 'CLIENT', 'OWNER']),
})

const DEFAULT_PREVIEW_DAYS: DayOfWeek[] = [
  DayOfWeek.SUNDAY,
  DayOfWeek.MONDAY,
  DayOfWeek.TUESDAY,
  DayOfWeek.WEDNESDAY,
  DayOfWeek.THURSDAY,
]

async function ensureDefaultPreviewAvailability(params: { doctorId?: string; facilityId?: string }) {
  const existingCount = await prisma.availability.count({
    where: {
      ...(params.doctorId ? { doctorId: params.doctorId } : { facilityId: params.facilityId }),
    },
  })
  if (existingCount > 0) return
  await prisma.availability.createMany({
    data: DEFAULT_PREVIEW_DAYS.map((dayOfWeek) => ({
      ...(params.doctorId ? { doctorId: params.doctorId } : { facilityId: params.facilityId }),
      dayOfWeek,
      startTime: '09:00',
      endTime: '17:00',
      slotMinutes: 30,
      isActive: true,
    })),
  })
}

async function getVerifiedOwner(userId: string) {
  return prisma.user.findFirst({
    where: { id: userId, deletedAt: null },
    select: {
      id: true,
      role: true,
      isActive: true,
      piUsername: true,
      email: true,
    },
  })
}

export async function GET() {
  try {
    const auth = await requireAuth()
    if (!auth.success) return fromAppError(auth.error)

    const dbUser = await getVerifiedOwner(auth.context.userId)
    if (!dbUser || !dbUser.isActive || dbUser.role !== Role.OWNER) {
      return forbidden('هذه الميزة متاحة لمالك المنصة فقط')
    }

    return ok({
      isRealOwner: true,
      activeRole: auth.context.role,
      isOwnerPreview: auth.context.role !== Role.OWNER,
    })
  } catch (err) {
    console.error('[GET /api/owner/preview-role]', err)
    return serverError()
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAuth()
    if (!auth.success) return fromAppError(auth.error)

    const dbUser = await getVerifiedOwner(auth.context.userId)
    if (!dbUser || !dbUser.isActive || dbUser.role !== Role.OWNER) {
      return forbidden('هذه الميزة متاحة لمالك المنصة فقط')
    }

    const body = await req.json().catch(() => null)
    const parsed = PreviewRoleSchema.safeParse(body)
    if (!parsed.success) {
      return badRequest('نوع المعاينة غير صحيح')
    }

    if (parsed.data.role === 'OWNER') {
      return ok({
        previewRole: 'OWNER',
        isOwnerPreview: false,
      })
    }

    if (parsed.data.role === 'CLIENT') {
      const clientProfile = await ensureClientProfile(dbUser.id)
      return ok({
        previewRole: 'CLIENT',
        isOwnerPreview: true,
        clientProfileId: clientProfile.id,
      })
    }

    if (parsed.data.role === 'FACILITY') {
      const facLicense = `OWNER-FAC-PREVIEW-${dbUser.id.slice(0, 8).toUpperCase()}`
      const existingFac = await prisma.facilityProfile.findUnique({
        where: { userId: dbUser.id },
        select: { id: true, approvalStatus: true, deletedAt: true },
      })
      let facilityProfileId = existingFac?.id
      if (!existingFac) {
        const createdFac = await prisma.facilityProfile.create({
          data: {
            userId: dbUser.id,
            name: dbUser.piUsername ? `مركز ${dbUser.piUsername} الطبي (معاينة)` : 'مركز المنصة الطبي (معاينة المالك)',
            type: FacilityType.MEDICAL_CENTER,
            description: 'ملف منشأة تجريبي خاص بمالك المنصة لمعاينة الأقسام والمناوبات والأطباء.',
            licenseNumber: facLicense,
            licenseDocUrl: '/api/avatars/owner-preview',
            approvalStatus: ApprovalStatus.APPROVED,
            approvedAt: new Date(),
            approvedBy: dbUser.id,
            country: 'SA',
            city: 'Riyadh',
            address: 'مركز المعاينة التجريبي — حي العليا',
          },
          select: { id: true },
        })
        facilityProfileId = createdFac.id
      } else if (existingFac.approvalStatus !== ApprovalStatus.APPROVED || existingFac.deletedAt) {
        await prisma.facilityProfile.update({
          where: { id: existingFac.id },
          data: { approvalStatus: ApprovalStatus.APPROVED, approvedAt: new Date(), approvedBy: dbUser.id, deletedAt: null },
        })
      }
      if (facilityProfileId) {
        await ensureDefaultPreviewAvailability({ facilityId: facilityProfileId })
      }
      return ok({ previewRole: 'FACILITY', isOwnerPreview: true, facilityProfileId })
    }

    const licenseNumber = `OWNER-PREVIEW-${dbUser.id.slice(0, 8).toUpperCase()}`
    const existing = await prisma.doctorProfile.findUnique({
      where: { userId: dbUser.id },
      select: { id: true, approvalStatus: true, deletedAt: true },
    })

    let doctorProfileId = existing?.id
    if (!existing) {
      const createdProfile = await prisma.doctorProfile.create({
        data: {
          userId: dbUser.id,
          firstName: dbUser.piUsername ? `د. ${dbUser.piUsername}` : 'د. المالك',
          lastName: '(معاينة)',
          specialization: 'طب عام وباطنية',
          subSpecialization: 'معاينة المنصة السريرية',
          yearsOfExperience: 8,
          languages: ['ar', 'en'],
          licenseNumber,
          licenseImageUrl: '/api/avatars/owner-preview',
          approvalStatus: ApprovalStatus.APPROVED,
          approvedAt: new Date(),
          approvedBy: dbUser.id,
          country: 'SA',
          city: 'Riyadh',
          address: 'عيادة المعاينة التجريبية — مركز المنصة الطبي',
          consultationFee: 5,
          acceptsInstantConsult: false,
          isOnlineForInstant: false,
          bio: 'ملف طبيب تجريبي خاص بمالك المنصة لتجربة الفحص السريري، الفيديو، وإصدار الوصفات الطبية.',
        },
        select: { id: true },
      })
      doctorProfileId = createdProfile.id
    } else if (existing.approvalStatus !== ApprovalStatus.APPROVED || existing.deletedAt) {
      await prisma.doctorProfile.update({
        where: { id: existing.id },
        data: {
          approvalStatus: ApprovalStatus.APPROVED,
          approvedAt: new Date(),
          approvedBy: dbUser.id,
          deletedAt: null,
        },
      })
    }

    if (doctorProfileId) {
      await ensureDefaultPreviewAvailability({ doctorId: doctorProfileId })
    }

    return ok({
      previewRole: 'DOCTOR',
      isOwnerPreview: true,
      doctorProfileId,
    })
  } catch (err) {
    console.error('[POST /api/owner/preview-role]', err)
    return serverError()
  }
}
