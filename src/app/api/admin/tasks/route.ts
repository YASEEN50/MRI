// src/app/api/admin/tasks/route.ts
import { NextRequest } from 'next/server'
import { requireOwnerAuth, requirePrivilegedAuth } from '@/infrastructure/auth/providers/role-guard'
import { hasAdminPermission, ADMIN_PERMISSION_KEYS } from '@/lib/admin/permissions'
import { prisma } from '@/lib/prisma'
import { ok, created, badRequest, fromAppError, serverError, fail } from '@/lib/api-response'
import { Prisma, Role, TaskStatus } from '@prisma/client'
import { UnauthorizedError } from '@/core/errors'
import { z } from 'zod'

const CreateSchema = z.object({
  assignedTo:  z.string().uuid(),
  title:       z.string().min(3).max(200),
  description: z.string().max(2000).optional(),
  category:    z.enum(['VERIFICATION','MODERATION','SUPPORT','OTHER']),
  priority:    z.enum(['LOW','MEDIUM','HIGH','URGENT']).default('MEDIUM'),
  dueDate:     z.string().datetime().optional(),
})

// GET — جلب المهام (كل أدمن يمكنه قراءة مهامه، والمالك أو من يملك canAssignTasks يمكنه عرض الكل)
export async function GET(req: NextRequest) {
  try {
    const auth = await requirePrivilegedAuth()
    if (!auth.success) return fromAppError(auth.error)

    const { userId, role } = auth.context
    const status = req.nextUrl.searchParams.get('status')
    const mineParam = req.nextUrl.searchParams.get('mine')
    const canViewAll =
      role === Role.OWNER ||
      (await hasAdminPermission(userId, role, ADMIN_PERMISSION_KEYS.canAssignTasks))

    if (mineParam === 'false' && !canViewAll) {
      return fromAppError(new UnauthorizedError('ليس لديك الصلاحية لعرض مهام الآخرين'))
    }

    const mine = mineParam === 'true' || !canViewAll

    const where: Prisma.AdminTaskWhereInput = {}
    if (status && status !== 'ALL') {
      const normalized = status === 'OPEN' ? TaskStatus.PENDING : status
      if (!Object.values(TaskStatus).includes(normalized as TaskStatus)) {
        return badRequest('Invalid task status filter')
      }
      where.status = normalized as TaskStatus
    }
    if (mine) where.assignedTo = userId

    const tasks = await prisma.adminTask.findMany({
      where,
      orderBy: [
        { priority: 'desc' },
        { createdAt: 'desc' },
      ],
      take: 100,
      include: {
        admin:    { select: { email: true, piUsername: true } },
        assigner: { select: { email: true, piUsername: true } },
      },
    })

    return ok(tasks)
  } catch (err) {
    console.error('[GET /api/admin/tasks]', err)
    return serverError()
  }
}

// POST — إنشاء مهمة جديدة (المالك فقط)
export async function POST(req: NextRequest) {
  try {
    const auth = await requireOwnerAuth()
    if (!auth.success) return fromAppError(auth.error)

    const body   = await req.json()
    const parsed = CreateSchema.safeParse(body)
    if (!parsed.success) return fail('بيانات غير صحيحة', { code: 'BAD_REQUEST', status: 400 })

    // التحقق أن المُعيَّن أدمن
    const admin = await prisma.user.findUnique({
      where: { id: parsed.data.assignedTo },
      select: { role: true },
    })
    if (!admin || admin.role !== Role.ADMIN) {
      return fail('المستخدم المحدد ليس مديراً', { code: 'FORBIDDEN', status: 403 })
    }

    const task = await prisma.adminTask.create({
      data: {
        assignedTo:  parsed.data.assignedTo,
        assignedBy:  auth.context.userId,
        title:       parsed.data.title,
        description: parsed.data.description,
        category:    parsed.data.category,
        priority:    parsed.data.priority,
        dueDate:     parsed.data.dueDate ? new Date(parsed.data.dueDate) : undefined,
      },
    })

    // إشعار للأدمن
    await prisma.notification.create({
      data: {
        userId: parsed.data.assignedTo,
        title:  '📋 مهمة جديدة مُسنَدة إليك',
        body:   `"${parsed.data.title}" — الأولوية: ${parsed.data.priority}`,
        type:   'TASK_ASSIGNED',
        data:   { taskId: task.id },
      },
    })

    return created({ id: task.id, message: 'تم إسناد المهمة' })
  } catch (err) {
    console.error('[POST /api/admin/tasks]', err)
    return serverError()
  }
}
