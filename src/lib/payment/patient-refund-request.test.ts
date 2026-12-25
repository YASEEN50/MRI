import { describe, expect, it } from 'vitest'
import {
  PatientRefundCompleteSchema,
  patientRefundValidationMessage,
} from './patient-refund-request'

const validUuid = '123e4567-e89b-12d3-a456-426614174000'

describe('PatientRefundCompleteSchema', () => {
  it('accepts auto completion without txHash', () => {
    const result = PatientRefundCompleteSchema.safeParse({
      action: 'auto',
      transactionId: validUuid,
    })
    expect(result.success).toBe(true)
    if (result.success) expect(result.data.txHash).toBe('')
  })

  it('accepts auto-all sweep without transactionId or txHash', () => {
    const result = PatientRefundCompleteSchema.safeParse({ action: 'auto-all' })
    expect(result.success).toBe(true)
  })

  it('accepts manual completion with a valid txHash', () => {
    const result = PatientRefundCompleteSchema.safeParse({
      transactionId: validUuid,
      txHash: '12345678abcdef',
    })
    expect(result.success).toBe(true)
    if (result.success) expect(result.data.action).toBe('complete')
  })

  it('rejects manual completion with missing or short txHash, naming txid', () => {
    for (const body of [
      { action: 'complete', transactionId: validUuid },
      { action: 'complete', transactionId: validUuid, txHash: 'short' },
      { action: 'complete', transactionId: validUuid, txHash: '   ' },
    ]) {
      const result = PatientRefundCompleteSchema.safeParse(body)
      expect(result.success).toBe(false)
      if (!result.success) {
        expect(patientRefundValidationMessage(result.error)).toContain('txid')
      }
    }
  })

  it('rejects auto completion without transactionId, naming it', () => {
    const result = PatientRefundCompleteSchema.safeParse({ action: 'auto' })
    expect(result.success).toBe(false)
    if (!result.success) {
      expect(patientRefundValidationMessage(result.error)).toContain('transactionId')
    }
  })

  it('rejects a non-uuid transactionId with an explicit reason', () => {
    const result = PatientRefundCompleteSchema.safeParse({
      action: 'auto',
      transactionId: 'not-a-uuid',
    })
    expect(result.success).toBe(false)
    if (!result.success) {
      expect(patientRefundValidationMessage(result.error)).toContain('transactionId')
    }
  })
})
