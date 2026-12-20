import { NextRequest } from 'next/server'
import { requireAdminPermission, ADMIN_PERMISSION_KEYS } from '@/lib/admin/permissions'
import { prisma } from '@/lib/prisma'
import { ok, fromAppError, serverError } from '@/lib/api-response'
import {
  buildVerificationV2Where,
  isTerminalVerificationState,
} from '@/lib/verification/pipeline-helpers'

export async function GET(req: NextRequest) {
  try {
    const auth = await requireAdminPermission(ADMIN_PERMISSION_KEYS.canViewVerification)
    if (!auth.success) return fromAppError(auth.error)

    const statusParam = req.nextUrl.searchParams.get('status') ?? 'PENDING_HUMAN'
    const assignFilter = req.nextUrl.searchParams.get('assign') ?? 'all'
    const riskFilter = req.nextUrl.searchParams.get('risk') ?? ''
    const search = req.nextUrl.searchParams.get('q') ?? ''
    const page = Math.max(1, Number(req.nextUrl.searchParams.get('page') ?? 1))
    const limit = Math.min(100, Math.max(1, Number(req.nextUrl.searchParams.get('limit') ?? 20)))
    const skip = (page - 1) * limit

    const where = buildVerificationV2Where({
      status: statusParam,
      assign: assignFilter,
      reviewerId: auth.context.userId,
      risk: riskFilter,
      search,
    })
    const isTerminal = isTerminalVerificationState(statusParam)

    const [sessions, total] = await Promise.all([
      prisma.verificationSession.findMany({
        where,
        orderBy: isTerminal
          ? [{ completedAt: 'desc' }, { updatedAt: 'desc' }]
          : [{ score: { finalScore: 'asc' } }, { updatedAt: 'asc' }],
        skip,
        take: limit,
        include: {
          doctor: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              specialization: true,
              licenseNumber: true,
              city: true,
              user: { select: { email: true } },
            },
          },
          score: {
            select: {
              finalScore: true,
              ocrConfidence: true,
              faceMatchScore: true,
              riskLevel: true,
              scoreBreakdown: true,
            },
          },
          documents: {
            select: {
              id: true,
              docType: true,
              storageKey: true,
              isProcessed: true,
              isFlagged: true,
              forensicsScore: true,
            },
          },
          fraudChecks: {
            where: { isFlagged: true, isResolved: false },
            select: { checkType: true, riskFlags: true },
          },
          assignedTo: {
            select: { id: true, email: true },
          },
          _count: { select: { internalNotes: true } },
        },
      }),
      prisma.verificationSession.count({ where }),
    ])

    const formatted = sessions.map((s: any) => ({
      sessionId: s.id,
      doctorId: s.doctorId,
      doctorName: `${s.doctor?.firstName ?? ''} ${s.doctor?.lastName ?? ''}`.trim(),
      specialization: s.doctor?.specialization ?? '',
      licenseNumber: s.doctor?.licenseNumber ?? '',
      city: s.doctor?.city ?? '',
      email: s.doctor?.user?.email ?? '',
      currentState: s.currentState,
      startedAt: s.startedAt,
      updatedAt: s.updatedAt,
      completedAt: s.completedAt,
      finalScore: s.score?.finalScore != null ? Number(s.score.finalScore) : null,
      ocrConfidence: s.score?.ocrConfidence != null ? Number(s.score.ocrConfidence) : null,
      faceMatchScore: s.score?.faceMatchScore != null ? Number(s.score.faceMatchScore) : null,
      riskLevel: s.score?.riskLevel ?? 'HIGH',
      scoreBreakdown: s.score?.scoreBreakdown ?? null,
      documentsCount: s.documents.length,
      hasLicense: s.documents.some((d: any) => d.docType === 'LICENSE'),
      hasCredentials: s.documents.some((d: any) => d.docType === 'CREDENTIAL'),
      hasSelfie: s.documents.some((d: any) => d.docType === 'SELFIE'),
      hasIdDoc: s.documents.some((d: any) => d.docType === 'ID_DOCUMENT'),
      flaggedDocs: s.documents.filter((d: any) => d.isFlagged).length,
      maxForensicsScore: s.documents.reduce(
        (m: number, d: any) => Math.max(m, Number(d.forensicsScore ?? 0)),
        0,
      ),
      fraudFlagsCount: s.fraudChecks.length,
      fraudFlags: s.fraudChecks.flatMap((f: any) => f.riskFlags),
      assignedToId: s.assignedToId,
      assigneeEmail: s.assignedTo?.email ?? null,
      internalNotesCount: s._count.internalNotes,
    }))

    return ok(formatted, { total, page, limit })
  } catch (err) {
    console.error('[GET /api/admin/verification-v2]', err)
    return serverError()
  }
}
