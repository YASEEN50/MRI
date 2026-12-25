import { NextRequest, NextResponse } from 'next/server'
import { autoCompletePendingPatientRefunds } from '@/lib/payment/instant-consult-escrow'
import { requireEnv } from '@/lib/env'
import { safeSecretEquals } from '@/lib/security/timing-safe'

/** Automatic retry sweep for pending Pi A2U refunds. */
export async function GET(req: NextRequest) {
  const authHeader = req.headers.get('authorization')
  const secret = requireEnv('CRON_SECRET')

  if (!safeSecretEquals(authHeader, `Bearer ${secret}`)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  try {
    const result = await autoCompletePendingPatientRefunds()
    return NextResponse.json({ success: true, ...result })
  } catch (err) {
    console.error('[Cron/refunds]', err)
    return NextResponse.json({ error: 'Internal error' }, { status: 500 })
  }
}
