import { NextRequest, NextResponse } from 'next/server'
import { processDueWithdrawals } from '@/lib/payment/auto-withdrawal'
import { requireEnv } from '@/lib/env'
import { safeSecretEquals } from '@/lib/security/timing-safe'

/** Retry sweep for unfinished automatic withdrawals. */
export const maxDuration = 60

export async function GET(req: NextRequest) {
  const authHeader = req.headers.get('authorization')
  const secret = requireEnv('CRON_SECRET')

  if (!safeSecretEquals(authHeader, `Bearer ${secret}`)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  try {
    const result = await processDueWithdrawals()
    return NextResponse.json({ success: true, ...result })
  } catch (err) {
    console.error('[Cron/withdrawals]', err)
    return NextResponse.json({ error: 'Internal error' }, { status: 500 })
  }
}
