import { afterEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@prisma/client', () => ({ Role: { OWNER: 'OWNER' } }))
vi.mock('@/lib/prisma', () => ({ prisma: { $queryRaw: vi.fn(async () => 1) } }))
vi.mock('@/infrastructure/auth/providers/role-guard', () => ({
  requireAuth: vi.fn(async () => ({ success: false })),
}))
vi.mock('@/lib/pi/api-key-diagnostic', () => ({
  diagnoseApiKeyApp: vi.fn(async () => null),
}))

import { GET } from './route'

const call = (authorization?: string) =>
  GET(
    new NextRequest('http://x/api/health', {
      headers: authorization ? { authorization } : {},
    }),
  )

afterEach(() => vi.unstubAllEnvs())

describe('GET /api/health', () => {
  it('shows anonymous callers only the status', async () => {
    vi.stubEnv('CRON_SECRET', 's3cret')
    const body = await (await call('Bearer wrong')).json()
    expect(body.status).toBe('ok')
    expect(Object.keys(body.services)).toEqual(['database'])
  })

  it('shows details to the cron secret holder', async () => {
    vi.stubEnv('CRON_SECRET', 's3cret')
    const body = await (await call('Bearer s3cret')).json()
    expect(body.services.piNetwork).toBeDefined()
  })
})
