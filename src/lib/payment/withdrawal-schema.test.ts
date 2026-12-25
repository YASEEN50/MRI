import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

describe('WithdrawalRequest schema stays aligned with DB migrations', () => {
  it('does not include unmigrated PaidAdvertisement refund columns on WithdrawalRequest', () => {
    const schema = readFileSync(join(process.cwd(), 'prisma/schema.prisma'), 'utf8')
    const wrMatch = schema.match(/model WithdrawalRequest \{([\s\S]*?)\n\}/)
    expect(wrMatch).not.toBeNull()
    const wrBody = wrMatch![1]
    expect(wrBody).not.toContain('refundStatus')
    expect(wrBody).not.toContain('refundAttempts')
    expect(wrBody).not.toContain('PaidAdRefundStatus')

    const adMatch = schema.match(/model PaidAdvertisement \{([\s\S]*?)\n\}/)
    expect(adMatch).not.toBeNull()
    expect(adMatch![1]).toContain('refundStatus    PaidAdRefundStatus')
  })
})
