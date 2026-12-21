import { NextRequest } from 'next/server'
import { requireOwnerAuth } from '@/infrastructure/auth/providers/role-guard'
import { prisma } from '@/lib/prisma'
import { fromAppError, ok, serverError } from '@/lib/api-response'

export const runtime = 'nodejs'

export async function GET(req: NextRequest) {
  try {
    const auth = await requireOwnerAuth()
    if (!auth.success) return fromAppError(auth.error)

    const source = req.nextUrl.searchParams.get('source') ?? 'all'
    const q = req.nextUrl.searchParams.get('q')?.trim().toLowerCase() ?? ''
    const limit = Math.min(100, Math.max(10, Number(req.nextUrl.searchParams.get('limit') ?? 60)))

    const [activityRows, auditRows] = await Promise.all([
      source === 'audit'
        ? Promise.resolve([])
        : prisma.activityLog.findMany({
            orderBy: { createdAt: 'desc' },
            take: limit,
            include: { actor: { select: { id: true, email: true, piUsername: true, role: true } } },
          }),
      source === 'activity'
        ? Promise.resolve([])
        : (prisma.auditLog.findMany({ orderBy: { createdAt: 'desc' }, take: limit }) as Promise<Array<{
            id: string; actorId: string; actorRole: string; action: string; targetType: string;
            targetId: string | null; payload: unknown; ipAddress: string | null; createdAt: Date
          }>>),
    ])

    const auditActorIds = Array.from(new Set(auditRows.map((r) => r.actorId).filter(Boolean)))
    const auditUsers = auditActorIds.length
      ? await prisma.user.findMany({
          where: { id: { in: auditActorIds } },
          select: { id: true, email: true, piUsername: true, role: true },
        })
      : []
    const userMap = new Map(auditUsers.map((u) => [u.id, u]))

    const normalized = [
      ...activityRows.map((a) => ({
        id: `act_${a.id}`,
        source: 'activity' as const,
        action: String(a.action),
        targetType: a.targetType,
        targetId: a.targetId,
        actorId: a.actorId,
        actorRole: a.actor.role,
        actorLabel: a.actor.piUsername ? `@${a.actor.piUsername}` : a.actor.email ?? a.actorId.slice(0, 8),
        details: a.details,
        ipAddress: a.ipAddress ?? null,
        createdAt: a.createdAt.toISOString(),
      })),
      ...auditRows.map((a) => {
        const u = userMap.get(a.actorId)
        return {
          id: `aud_${a.id}`,
          source: 'audit' as const,
          action: a.action,
          targetType: a.targetType,
          targetId: a.targetId ?? null,
          actorId: a.actorId,
          actorRole: u?.role ?? a.actorRole,
          actorLabel: u?.piUsername ? `@${u.piUsername}` : u?.email ?? a.actorId.slice(0, 8),
          details: a.payload,
          ipAddress: a.ipAddress ?? null,
          createdAt: a.createdAt.toISOString(),
        }
      }),
    ]
      .filter((row) => !q || row.action.toLowerCase().includes(q) || row.targetType.toLowerCase().includes(q) || row.actorLabel.toLowerCase().includes(q) || (row.targetId ?? '').toLowerCase().includes(q))
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .slice(0, limit)

    return ok(normalized)
  } catch (err) {
    console.error('[GET /api/owner/audit-logs]', err)
    return serverError()
  }
}
