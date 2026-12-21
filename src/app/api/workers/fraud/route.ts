import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { z } from 'zod'
import { requireEnv } from '@/lib/env'
import { safeSecretEquals } from '@/lib/security/timing-safe'
import { runFraudScoringForSession } from '@/lib/verification/fraud-pipeline'

export const runtime = 'nodejs'
export const maxDuration = 60

const JobSchema = z.object({
  jobId: z.string().uuid(),
  sessionId: z.string().uuid(),
  doctorId: z.string().uuid(),
})

export async function POST(req: NextRequest) {
  const secret = req.headers.get('x-worker-secret')
  if (!safeSecretEquals(secret, requireEnv('WORKER_SECRET'))) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const body = await req.json().catch(() => null)
  const parsed = JobSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid payload' }, { status: 400 })
  }

  const { jobId, sessionId, doctorId } = parsed.data
  const existing = await prisma.jobTracking.findUnique({ where: { id: jobId } }).catch(() => null)
  if (existing?.status === 'completed') {
    return NextResponse.json({ success: true, skipped: true })
  }

  await prisma.jobTracking.update({
    where: { id: jobId },
    data: { status: 'processing', attempts: { increment: 1 }, updatedAt: new Date() },
  }).catch(() => {})

  try {
    const out = await runFraudScoringForSession({ sessionId, doctorId, source: 'fraud-worker' })
    await prisma.jobTracking.update({
      where: { id: jobId },
      data: {
        status: 'completed',
        completedAt: new Date(),
        updatedAt: new Date(),
        result: { riskScore: out.riskScore, riskLevel: out.riskLevel, flags: out.flags },
      },
    })
    return NextResponse.json({
      success: true,
      riskScore: out.riskScore,
      riskLevel: out.riskLevel,
      flags: out.flags,
    })
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unknown'
    console.error(`[fraud-worker] Job ${jobId} failed:`, msg)
    await prisma.jobTracking.update({
      where: { id: jobId },
      data: { status: 'failed', lastError: msg, lastErrorAt: new Date(), updatedAt: new Date() },
    }).catch(() => {})
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
