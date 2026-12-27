// src/app/api/health/route.ts
// Health check endpoint — للتحقق من حالة النظام
import { NextRequest, NextResponse } from 'next/server'
import { Role } from '@prisma/client'
import { requireAuth } from '@/infrastructure/auth/providers/role-guard'
import { safeSecretEquals } from '@/lib/security/timing-safe'
import { getMissingR2EnvVars, getStorageProvider } from '@/infrastructure/storage/storage.factory'
import { prisma } from '@/lib/prisma'
import { getPiApiKeySource, getPiNetworkApiKey, isPiSandboxMode } from '@/lib/pi/pi-api-key'
import { diagnoseApiKeyApp } from '@/lib/pi/api-key-diagnostic'
import {
  getPiWalletPrivateSeed,
  isAutoA2UConfigured,
} from '@/lib/pi/a2u-payout'
import { deriveAppWalletAddress } from '@/lib/pi/app-wallet-address'

export const runtime = 'nodejs'

/** Configuration details are for the owner (or a cron-secret holder) only. */
async function canSeeDetails(req: NextRequest): Promise<boolean> {
  const secret = process.env.CRON_SECRET
  if (secret && safeSecretEquals(req.headers.get('authorization'), `Bearer ${secret}`)) {
    return true
  }
  try {
    return (await requireAuth({ roles: [Role.OWNER] })).success
  } catch {
    return false
  }
}

export async function GET(req: NextRequest) {
  const start = Date.now()

  try {
    // اختبار اتصال قاعدة البيانات
    await prisma.$queryRaw`SELECT 1`
    const dbLatency = Date.now() - start

    if (!(await canSeeDetails(req))) {
      return NextResponse.json({
        status: 'ok',
        timestamp: new Date().toISOString(),
        services: { database: { status: 'ok' } },
      })
    }

    // Public address only — never any part of the seed. The owner tries
    // candidate seeds one by one in Vercel alone, redeploys, then compares
    // appWalletAddress here with the app wallet address in Pi Developer
    // Portal to learn which seed is the MRI app-wallet seed.
    const appWalletAddress = deriveAppWalletAddress(getPiWalletPrivateSeed())
    // Which app/network the effective API key belongs to, from the
    // incomplete A2U payments it can see. Public fields only.
    const apiKeyApp = await diagnoseApiKeyApp(getPiNetworkApiKey())

    return NextResponse.json({
      status:    'ok',
      timestamp: new Date().toISOString(),
      version:   process.env.npm_package_version ?? '0.1.0',
      services: {
        database: { status: 'ok', latencyMs: dbLatency },
        storage:  {
          provider: getStorageProvider(),
          r2Missing: getStorageProvider() === 'r2' ? getMissingR2EnvVars() : [],
        },
        deepface: { status: process.env.DEEPFACE_SERVICE_URL ? 'configured' : 'fallback-local' },
        piNetwork: {
          mode:      isPiSandboxMode() ? 'sandbox' : 'live',
          payments:  getPiNetworkApiKey() ? 'configured' : 'missing_key',
          autoA2UConfigured: isAutoA2UConfigured() && !!appWalletAddress,
          walletSeed: !getPiWalletPrivateSeed()
            ? 'missing'
            : appWalletAddress
              ? 'configured'
              : 'invalid_format',
          appWalletAddress,
          apiKeySource: getPiApiKeySource(),
          apiKeyApp,
        },
        sentry: {
          status: process.env.SENTRY_DSN || process.env.NEXT_PUBLIC_SENTRY_DSN
            ? 'configured'
            : 'disabled',
        },
      },
    })
  } catch (err) {
    console.error('[GET /api/health]', err)
    return NextResponse.json({
      status:    'error',
      timestamp: new Date().toISOString(),
    }, { status: 503 })
  }
}
