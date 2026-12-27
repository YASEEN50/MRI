import { afterEach, describe, expect, it, vi } from 'vitest'

const limit = vi.fn()

vi.mock('@upstash/redis', () => ({ Redis: class {} }))
vi.mock('@upstash/ratelimit', () => ({
  Ratelimit: class {
    static slidingWindow() { return {} }
    limit = limit
  },
}))

describe('upstash rate limit', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
    limit.mockReset()
  })

  it('falls back to the memory limit when Upstash throws', async () => {
    vi.stubEnv('UPSTASH_REDIS_REST_URL', 'https://example.invalid')
    vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', 'test-token')
    vi.spyOn(console, 'error').mockImplementation(() => {})
    limit.mockRejectedValue(new Error('network down'))
    const { rateLimitAuth } = await import('./upstash-rate-limit')

    for (let i = 0; i < 20; i++) {
      expect((await rateLimitAuth('1.2.3.4', 'outage')).success).toBe(true)
    }
    expect((await rateLimitAuth('1.2.3.4', 'outage')).success).toBe(false)
  })

  it('uses the Upstash answer when it is reachable', async () => {
    vi.stubEnv('UPSTASH_REDIS_REST_URL', 'https://example.invalid')
    vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', 'test-token')
    limit.mockResolvedValue({ success: false, remaining: 0, reset: Date.now() + 30_000 })
    const { rateLimitPayment } = await import('./upstash-rate-limit')

    expect((await rateLimitPayment('5.6.7.8')).success).toBe(false)
  })
})
