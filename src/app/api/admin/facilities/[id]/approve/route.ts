import { NextRequest } from 'next/server'
import { Role, ApprovalStatus } from '@prisma/client'
import { requireAdminPermission, ADMIN_PERMISSION_KEYS } from '@/lib/admin/permissions'
import { ok, fromAppError, serverError, fail } from '@/lib/api-response'
import { prisma } from '@/lib/prisma'
import { z } from 'zod'

const ActionSchema = z.object({
  action: z.enum(['approve', 'reject']),
  notes: z.string().optional(),
})

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params
    const body = await req.json()
    const parsed = ActionSchema.safeParse(body)
    if (!parsed.success) return fail('بيانات غير صحيحة', { code: 'BAD_REQUEST', status: 400 })

    const auth = await requireAdminPermission(ADMIN_PERMISSION_KEYS.canApproveFacility)
    if (!auth.success) return fromAppError(auth.error)

    const { action, notes } = parsed.data

    const facility = await prisma.facilityProfile.update({
      where: { id },
      data: {
        approvalStatus: action === 'approve' ? ApprovalStatus.APPROVED : ApprovalStatus.REJECTED,
        approvedBy: auth.context.userId,
        approvedAt: action === 'approve' ? new Date() : undefined,
        approvalNotes: notes ?? null,
        updatedAt: new Date(),
      },
      select: { userId: true, name: true },
    })

    await prisma.notification
      .create({
        data: {
          userId: facility.userId,
          title:
            action === 'approve'
              ? '🎉 تمت الموافقة على منشأتك'
              : '❌ تم رفض طلب المنشأة',
          body:
            action === 'approve'
              ? `تهانينا! تم اعتماد منشأة "${facility.name}". يمكنك الآن ضبط أوقات العمل والأقسام وإدارة الأطباء.`
              : `تم رفض طلب اعتماد منشأة "${facility.name}".${notes ? ' السبب: ' + notes : ''}`,
          type: action === 'approve' ? 'FACILITY_APPROVED' : 'FACILITY_REJECTED',
          data: { facilityId: id, notes: notes ?? null },
        },
      })
      .catch(() => {})

    return ok({ message: action === 'approve' ? 'تمت الموافقة بنجاح' : 'تم رفض الطلب' })
  } catch (err) {
    console.error('[approve facility]', err)
    return serverError()
  }
}
