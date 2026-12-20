// src/app/api/owner/assign-admin/route.ts
import { NextRequest } from 'next/server'
import { Role } from '@prisma/client'
import { requireOwnerAuth } from '@/infrastructure/auth/providers/role-guard'
import { ok, fromAppError, serverError, fail } from '@/lib/api-response'
import { prisma } from '@/lib/prisma'
import { z } from 'zod'
import { ALL_ADMIN_PERMISSIONS, ADMIN_PERMISSION_KEYS } from '@/lib/admin/permissions'

const SAFE_OPERATIONAL_PERMISSIONS = [
  ADMIN_PERMISSION_KEYS.canViewVerification,
  ADMIN_PERMISSION_KEYS.canApproveDoctor,
  ADMIN_PERMISSION_KEYS.canRejectDoctor,
  ADMIN_PERMISSION_KEYS.canApproveFacility,
  ADMIN_PERMISSION_KEYS.canModerateContent,
  ADMIN_PERMISSION_KEYS.canManageSupport,
  ADMIN_PERMISSION_KEYS.canViewAnalytics,
  ADMIN_PERMISSION_KEYS.canViewUsers,
]

const AssignSchema = z.object({
  userId: z.string().uuid(),
  reason: z.string().max(500).optional(),
  preset: z.enum(['OPERATIONAL', 'FULL']).optional(),
  permissions: z.array(z.string()).optional(),
})

export async function POST(req: NextRequest) {
  try {
    const auth = await requireOwnerAuth()
    if (!auth.success) return fromAppError(auth.error)

    const body = await req.json()
    const parsed = AssignSchema.safeParse(body)
    if (!parsed.success) return fail('بيانات غير صحيحة', { code: 'BAD_REQUEST', status: 400 })

    const { userId, reason, preset = 'OPERATIONAL', permissions } = parsed.data
    const user = await prisma.user.findFirst({
      where: { id: userId, deletedAt: null },
      select: { id: true, email: true, role: true, piUsername: true },
    })
    if (!user) return fail('المستخدم غير موجود', { code: 'NOT_FOUND', status: 404 })
    if (user.role === Role.OWNER) return fail('لا يمكن تعديل صلاحيات المالك', { code: 'BAD_REQUEST', status: 400 })
    if (user.role === Role.ADMIN) return fail('المستخدم أدمن بالفعل', { code: 'CONFLICT', status: 409 })

    const validKeys = new Set<string>(ALL_ADMIN_PERMISSIONS.map((p) => p.key))
    const chosenPermissions = Array.isArray(permissions) && permissions.length > 0
      ? permissions.filter((p) => validKeys.has(p))
      : preset === 'FULL'
        ? ALL_ADMIN_PERMISSIONS.map((p) => p.key)
        : SAFE_OPERATIONAL_PERMISSIONS
    await prisma.user.update({ where: { id: userId }, data: { role: Role.ADMIN } })
    if (chosenPermissions.length > 0) {
      await prisma.adminPermission.createMany({
        data: chosenPermissions.map((perm) => ({
          adminId: userId,
          permission: perm,
          granted: true,
          grantedBy: auth.context.userId,
        })),
        skipDuplicates: true,
      })
    }

    await prisma.activityLog.create({
      data: {
        actorId: auth.context.userId,
        action: 'CREATE_ADMIN',
        targetType: 'USER',
        targetId: userId,
        details: { previousRole: user.role, reason },
      },
    })

    await prisma.notification.create({
      data: {
        userId,
        title: '🛡️ تم تعيينك مديراً',
        body: 'تم تعيينك مديراً في المنصة الطبية.',
        type: 'ADMIN_ASSIGNED',
        data: { reason },
      },
    })

    const displayName = user.email ?? user.piUsername ?? userId.slice(0, 8)
    return ok({ message: `تم تعيين ${displayName} مديراً بنجاح` })
  } catch (err) {
    console.error('[POST /api/owner/assign-admin]', err)
    return serverError()
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const auth = await requireOwnerAuth()
    if (!auth.success) return fromAppError(auth.error)

    const body = await req.json()
    const parsed = AssignSchema.safeParse(body)
    if (!parsed.success) return fail('بيانات غير صحيحة', { code: 'BAD_REQUEST', status: 400 })

    const { userId, reason } = parsed.data
    const user = await prisma.user.findFirst({
      where: { id: userId, deletedAt: null },
      select: {
        id: true, email: true, role: true, piUsername: true,
        doctorProfile: { select: { id: true, deletedAt: true } },
        facilityProfile: { select: { id: true, deletedAt: true } },
      },
    })
    if (!user) return fail('المستخدم غير موجود', { code: 'NOT_FOUND', status: 404 })
    if (user.role === Role.OWNER) return fail('لا يمكن تعديل صلاحيات المالك', { code: 'BAD_REQUEST', status: 400 })
    if (user.role !== Role.ADMIN) return fail('المستخدم ليس أدمن', { code: 'BAD_REQUEST', status: 400 })
    const restoredRole =
      user.doctorProfile && !user.doctorProfile.deletedAt
        ? Role.DOCTOR
        : user.facilityProfile && !user.facilityProfile.deletedAt
          ? Role.FACILITY
          : Role.CLIENT
    await prisma.user.update({ where: { id: userId }, data: { role: restoredRole } })

    await prisma.adminPermission.deleteMany({ where: { adminId: userId } })

    await prisma.activityLog.create({
      data: {
        actorId: auth.context.userId,
        action: 'REMOVE_ADMIN',
        targetType: 'USER',
        targetId: userId,
        details: { reason },
      },
    })

    const displayName = user.email ?? user.piUsername ?? userId.slice(0, 8)
    return ok({ message: `تم إزالة صلاحيات ${displayName} بنجاح` })
  } catch (err) {
    console.error('[DELETE /api/owner/assign-admin]', err)
    return serverError()
  }
}

export async function GET(req: NextRequest) {
  try {
    const auth = await requireOwnerAuth()
    if (!auth.success) return fromAppError(auth.error)

    const type       = req.nextUrl.searchParams.get('type')
    const email      = req.nextUrl.searchParams.get('email')
    const piUsername = req.nextUrl.searchParams.get('piUsername')
    const userId     = req.nextUrl.searchParams.get('userId')

    // جلب كل الأدمنز
    if (type === 'admins') {
      const admins = await prisma.user.findMany({
        where: { role: Role.ADMIN, deletedAt: null },
        select: { id: true, email: true, piUsername: true, createdAt: true },
        orderBy: { createdAt: 'desc' },
      })
      return ok(admins)
    }

    // البحث بالـ userId مباشرة
    if (userId) {
      const user = await prisma.user.findFirst({
        where: { id: userId, deletedAt: null },
        select: { id: true, email: true, role: true, piUsername: true },
      })
      return ok(user ? [user] : [])
    }

    // البحث بالـ piUsername
    if (piUsername) {
      const users = await prisma.user.findMany({
        where: {
          piUsername: { contains: piUsername, mode: 'insensitive' },
          deletedAt: null,
          role: { notIn: [Role.OWNER] },
        },
        select: { id: true, email: true, role: true, piUsername: true },
        take: 5,
      })
      return ok(users)
    }

    // البحث بالبريد الإلكتروني
    if (email) {
      const users = await prisma.user.findMany({
        where: {
          email: { contains: email, mode: 'insensitive' },
          deletedAt: null,
          role: { notIn: [Role.OWNER] },
        },
        select: { id: true, email: true, role: true, piUsername: true },
        take: 5,
      })
      return ok(users)
    }

    return ok([])
  } catch (err) {
    console.error('[GET /api/owner/assign-admin]', err)
    return serverError()
  }
}