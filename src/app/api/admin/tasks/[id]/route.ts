// src/app/api/admin/tasks/[id]/route.ts
import { NextRequest } from 'next/server'
import { requireOwnerAuth, requirePrivilegedAuth } from '@/infrastructure/auth/providers/role-guard'
import { prisma } from '@/lib/prisma'
import { ok, fromAppError, serverError, fail } from '@/lib/api-response'
import { Role } from '@prisma/client'
import { z } from 'zod'

const UpdateSchema = z.object({
  status: z.enum(['IN_PROGRESS','COMPLETED','CANCELLED']).optional(),
  notes:  z.string().max(1000).optional(),
})

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requirePrivilegedAuth()
    if (!auth.success) return fromAppError(auth.error)

    const { id }   = await params
    const body     = await req.json()
    const parsed   = UpdateSchema.safeParse(body)
    if (!parsed.success) return fail('بيانات غير صحيحة', { code: 'BAD_REQUEST', status: 400 })

    const task = await prisma.adminTask.findUnique({ where: { id } })
    if (!task) return fail('المهمة غير موجودة', { code: 'NOT_FOUND', status: 404 })

    // الأدمن يمكنه فقط تحديث مهامه
    if (auth.context.role === Role.ADMIN && task.assignedTo !== auth.context.userId) {
      return fail('غير مصرح', { code: 'FORBIDDEN', status: 403 })
    }

    await prisma.adminTask.update({
      where: { id },
      data: {
        ...(parsed.data.status && { status: parsed.data.status }),
        ...(parsed.data.notes  && { notes:  parsed.data.notes }),
        ...(parsed.data.status === 'COMPLETED' && { completedAt: new Date() }),
      },
    })

    return ok({ message: 'تم تحديث المهمة' })
  } catch (err) {
    console.error('[PATCH /api/admin/tasks/[id]]', err)
    return serverError()
  }
}

export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireOwnerAuth()
    if (!auth.success) return fromAppError(auth.error)

    const { id } = await params
    await prisma.adminTask.delete({ where: { id } })
    return ok({ message: 'تم حذف المهمة' })
  } catch (err) {
    console.error('[DELETE /api/admin/tasks/[id]]', err)
    return serverError()
  }
}
