// src/app/api/admin/config/route.ts
import { NextRequest } from 'next/server'
import { requireAdminPermission, ADMIN_PERMISSION_KEYS } from '@/lib/admin/permissions'
import { requireOwnerAuth } from '@/infrastructure/auth/providers/role-guard'
import { prisma } from '@/lib/prisma'
import { ok, fromAppError, serverError, fail } from '@/lib/api-response'
import { Role } from '@prisma/client'
import { z } from 'zod'

export async function GET() {
  try {
    const auth = await requireAdminPermission(ADMIN_PERMISSION_KEYS.canViewAnalytics)
    if (!auth.success) return fromAppError(auth.error)

    const configs = await prisma.systemConfig.findMany({ orderBy: { key: 'asc' } })
    return ok(Object.fromEntries(configs.map((c: { key: string; value: string }) => [c.key, c.value])))
  } catch (err) {
    console.error('[GET /api/admin/config]', err)
    return serverError()
  }
}

const ConfigSchema = z.record(z.string())

export async function PUT(req: NextRequest) {
  try {
    const auth = await requireOwnerAuth()
    if (!auth.success) return fromAppError(auth.error)

    const body   = await req.json()
    const parsed = ConfigSchema.safeParse(body)
    if (!parsed.success) return fail('بيانات غير صحيحة', { code: 'BAD_REQUEST', status: 400 })

    const updates = Object.entries(parsed.data)
    await Promise.all(updates.map(([key, value]) =>
      prisma.systemConfig.upsert({
        where:  { key },
        update: { value },
        create: { key, value },
      })
    ))

    return ok({ message: 'تم تحديث الإعدادات بنجاح' })
  } catch (err) {
    console.error('[PUT /api/admin/config]', err)
    return serverError()
  }
}
