import { NextRequest } from 'next/server'
import { z } from 'zod'
import { requireOwnerAuth } from '@/infrastructure/auth/providers/role-guard'
import { prisma } from '@/lib/prisma'
import type { Prisma } from '@prisma/client'
import { fromAppError, fromZodError, ok, serverError } from '@/lib/api-response'
import { getPlatformConfig, savePlatformConfig } from '@/lib/payment/platform-config'

export const runtime = 'nodejs'

const UpdateSchema = z.object({
  platformFeeRate: z.number().min(0).max(0.3).optional(),
  minDoctorWithdrawalPi: z.number().min(0.1).max(1000).optional(),
  platformAnnouncement: z.string().max(500).optional(),
  maintenanceNoticeEnabled: z.boolean().optional(),
})

export async function GET() {
  try {
    const auth = await requireOwnerAuth()
    if (!auth.success) return fromAppError(auth.error)
    return ok(await getPlatformConfig())
  } catch (err) {
    console.error('[GET /api/owner/platform-config]', err)
    return serverError()
  }
}

export async function PUT(req: NextRequest) {
  try {
    const auth = await requireOwnerAuth()
    if (!auth.success) return fromAppError(auth.error)
    const body = await req.json().catch(() => null)
    const parsed = UpdateSchema.safeParse(body)
    if (!parsed.success) return fromZodError(parsed.error)
    const saved = await savePlatformConfig(parsed.data)
    await prisma.auditLog.create({
      data: {
        actorId: auth.context.userId,
        actorRole: 'OWNER',
        action: 'OWNER_PLATFORM_CONFIG_UPDATED',
        targetType: 'SYSTEM_CONFIG',
        targetId: 'platform',
        payload: saved as unknown as Prisma.InputJsonValue,
        hmacSignature: 'owner-config',
      },
    }).catch(() => undefined)
    return ok(saved)
  } catch (err) {
    console.error('[PUT /api/owner/platform-config]', err)
    return serverError()
  }
}
