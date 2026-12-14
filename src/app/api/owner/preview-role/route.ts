import { NextRequest } from 'next/server'
import { ApprovalStatus, Role } from '@prisma/client'
import { z } from 'zod'
import { requireAuth } from '@/infrastructure/auth/providers/role-guard'
import { prisma } from '@/lib/prisma'
import { badRequest, forbidden, ok, serverError, fromAppError } from '@/lib/api-response'

export const runtime = 'nodejs'

const PreviewRoleSchema = z.object({
  role: z.enum(['DOCTOR', 'OWNER']),
})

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
