// src/app/api/cron/reminders/route.ts
// vercel.json: { "crons": [{ "path": "/api/cron/reminders", "schedule": "0 8 * * *" }] }
// Hobby plan: cron may run once per day only.

import { NextRequest, NextResponse } from 'next/server'
import { processDueReminders } from '@/lib/cron/reminders.service'
import {
  expireStaleInstantConsults,
  finalizeExpiredInstantSessions,
} from '@/lib/instant-consult/service'
import { autoCompletePendingPatientRefunds } from '@/lib/payment/instant-consult-escrow'
import { requireEnv } from '@/lib/env'
import { safeSecretEquals } from '@/lib/security/timing-safe'

export async function GET(req: NextRequest) {
  const authHeader = req.headers.get('authorization')
  const secret     = requireEnv('CRON_SECRET')

  if (!safeSecretEquals(authHeader, `Bearer ${secret}`)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  try {
    const result = await processDueReminders()
    await expireStaleInstantConsults()
    const completedSessions = await finalizeExpiredInstantSessions()
    const refunds = await autoCompletePendingPatientRefunds().catch((err) => {
      console.error('[Cron/Reminders refunds]', err)
      return null
    })
    console.log('[Cron/Reminders]', result, { completedSessions, refunds })
    return NextResponse.json({ success: true, ...result, completedSessions, refunds })
  } catch (err) {
    console.error('[Cron/Reminders] Error:', err)
    return NextResponse.json({ error: 'Internal error' }, { status: 500 })
  }
}
