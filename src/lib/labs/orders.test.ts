import { describe, expect, it } from 'vitest'
import { FacilityType, LabOrderStatus, Role } from '@prisma/client'
import {
  canFacilityUploadLabResult,
  canPatientUploadLabResult,
  canTransitionLabOrder,
  generateLabOrderCode,
  isDiagnosticFacilityType,
  normalizeLabTests,
} from '@/lib/labs/orders'

describe('lab orders domain helpers', () => {
  it('formats deterministic order code', () => {
    const code = generateLabOrderCode('ab12-cd34-ef56', new Date('2026-12-22T10:00:00Z'))
    expect(code).toBe('LAB-20261222-AB12CD')
  })

  it('normalizes and deduplicates tests up to 20 items', () => {
    const res = normalizeLabTests(['  CBC  ', 'cbc', '', 'HbA1c', '  MRI   Brain '])
    expect(res).toEqual(['CBC', 'HbA1c', 'MRI Brain'])
    const many = Array.from({ length: 25 }, (_, i) => `Test ${i + 1}`)
    expect(normalizeLabTests(many)).toHaveLength(20)
  })

  it('accepts diagnostic facility types only', () => {
    expect(isDiagnosticFacilityType(FacilityType.LABORATORY)).toBe(true)
    expect(isDiagnosticFacilityType(FacilityType.HOSPITAL)).toBe(true)
    expect(isDiagnosticFacilityType(FacilityType.MEDICAL_CENTER)).toBe(true)
    expect(isDiagnosticFacilityType(FacilityType.PHARMACY)).toBe(false)
    expect(isDiagnosticFacilityType(FacilityType.UNIVERSITY)).toBe(false)
  })

  it('enforces role-based order transitions', () => {
    expect(canTransitionLabOrder(LabOrderStatus.ORDERED, LabOrderStatus.ACCEPTED, Role.FACILITY)).toBe(true)
    expect(canTransitionLabOrder(LabOrderStatus.ORDERED, LabOrderStatus.ACCEPTED, Role.DOCTOR)).toBe(false)
    expect(canTransitionLabOrder(LabOrderStatus.RESULT_UPLOADED, LabOrderStatus.REVIEWED, Role.DOCTOR)).toBe(true)
    expect(canTransitionLabOrder(LabOrderStatus.RESULT_UPLOADED, LabOrderStatus.REVIEWED, Role.FACILITY)).toBe(false)
    expect(canTransitionLabOrder(LabOrderStatus.ORDERED, LabOrderStatus.CANCELLED, Role.CLIENT)).toBe(true)
    expect(canTransitionLabOrder(LabOrderStatus.REVIEWED, LabOrderStatus.CANCELLED, Role.DOCTOR)).toBe(false)
    expect(canTransitionLabOrder(LabOrderStatus.CANCELLED, LabOrderStatus.ACCEPTED, Role.FACILITY)).toBe(false)
  })

  it('controls result upload eligibility by status', () => {
    expect(canPatientUploadLabResult(LabOrderStatus.ORDERED)).toBe(true)
    expect(canPatientUploadLabResult(LabOrderStatus.RESULT_UPLOADED)).toBe(false)
    expect(canFacilityUploadLabResult(LabOrderStatus.RESULT_UPLOADED)).toBe(true)
    expect(canFacilityUploadLabResult(LabOrderStatus.REVIEWED)).toBe(false)
    expect(canFacilityUploadLabResult(LabOrderStatus.CANCELLED)).toBe(false)
  })
})
