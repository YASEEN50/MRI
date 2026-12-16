import { describe, expect, it } from 'vitest'
import {
  buildVerificationV2Where,
  compareLicenseValues,
  isTerminalVerificationState,
} from '@/lib/verification/pipeline-helpers'

describe('verification pipeline helpers', () => {
  it('enforces isActive=true for pending queue and omits it for terminal states', () => {
    const pending = buildVerificationV2Where({ status: 'PENDING_HUMAN', assign: 'unassigned', reviewerId: 'rev-1' })
    expect(pending.isActive).toBe(true)
    expect(pending.assignedToId).toBeNull()
    expect(pending.currentState).toEqual({ in: ['PENDING_HUMAN', 'ADMIN_REVIEW'] })

    const approved = buildVerificationV2Where({ status: 'APPROVED' })
    expect(approved.isActive).toBeUndefined()
    expect(approved.currentState).toBe('APPROVED')

    const rejected = buildVerificationV2Where({ status: 'REJECTED', risk: 'HIGH' })
    expect(rejected.isActive).toBeUndefined()
    expect(rejected.score).toEqual({ riskLevel: 'HIGH' })
    expect(isTerminalVerificationState('APPROVED')).toBe(true)
    expect(isTerminalVerificationState('PENDING_HUMAN')).toBe(false)
  })

  it('compares registered vs OCR-extracted license numbers accurately', () => {
    expect(compareLicenseValues('SA-12345', 'sa 12345')).toBe('MATCH')
    expect(compareLicenseValues('SA-12345', 'SA-99999')).toBe('MISMATCH')
    expect(compareLicenseValues('SA-12345', null)).toBe('UNKNOWN')
  })
})
