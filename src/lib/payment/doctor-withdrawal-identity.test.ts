import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const read = (rel: string) => readFileSync(join(process.cwd(), rel), 'utf8')

describe('doctor withdrawal identity gate', () => {
  it('does not call the invented Pi KYC endpoint', () => {
    const sdk = read('src/infrastructure/pi-network/pi-sdk.service.ts')
    const withdrawal = read('src/lib/payment/doctor-withdrawal.ts')
    expect(sdk).not.toContain('getKYCStatus')
    expect(sdk).not.toContain('/v2/users/')
    expect(withdrawal).not.toContain('requirePiKycForWithdrawal')
  })

  it('gates on bound Pi uid and approved professional verification', () => {
    const withdrawal = read('src/lib/payment/doctor-withdrawal.ts')
    expect(withdrawal).toContain('if (!doctor.user.piUid)')
    expect(withdrawal).toContain("doctor.approvalStatus !== 'APPROVED'")
    expect(withdrawal).toContain('piBalance: { gte: amount }')
  })
})
