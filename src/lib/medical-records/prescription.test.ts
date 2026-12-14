import { describe, expect, it } from 'vitest'
import {
  formatPrescriptionClipboardText,
  generateRxNumber,
  parseClinicalReport,
  serializeClinicalReport,
} from '@/lib/medical-records/prescription'

describe('clinical report & prescription helpers', () => {
  it('generates deterministic Rx numbers', () => {
    const rx = generateRxNumber('ab12cd34-ef56', new Date('2026-12-14T10:00:00Z'))
    expect(rx).toBe('RX-20261214-AB12CD')
  })

  it('serializes and parses structured prescriptions cleanly', () => {
    const payload = {
      __v: 1 as const,
      kind: 'CLINICAL_REPORT' as const,
      rxNumber: 'RX-20261214-AB12CD',
      diagnosis: 'التهاب الحلق الحاد',
      report: 'يحتاج إلى راحة وشرب سوائل دافئة',
      medications: [
        {
          name: 'Amoxicillin 500mg',
          dosage: 'كبسولة واحدة',
          frequency: 'كل 8 ساعات',
          duration: '7 أيام',
          instructions: 'بعد الأكل',
        },
      ],
      followUpNote: 'مراجعة بعد أسبوع عند استمرار الحرارة',
      issuedAt: '2026-12-14T10:00:00.000Z',
    }
    const raw = serializeClinicalReport(payload)
    const parsed = parseClinicalReport(raw)
    expect(parsed).toEqual(payload)
  })

  it('returns null for legacy plain-text or invalid descriptions', () => {
    expect(parseClinicalReport(null)).toBeNull()
    expect(parseClinicalReport('فحص دوري طبيعي')).toBeNull()
    expect(parseClinicalReport('{invalid-json')).toBeNull()
  })

  it('formats pharmacist clipboard summary cleanly', () => {
    const text = formatPrescriptionClipboardText({
      doctorName: 'د. أحمد علي',
      doctorSpecialty: 'باطنية',
      doctorLicense: 'LIC-991',
      patientName: 'محمد سالم',
      payload: {
        __v: 1,
        kind: 'CLINICAL_REPORT',
        rxNumber: 'RX-20261214-123456',
        diagnosis: 'نزلة برد',
        report: '',
        medications: [
          {
            name: 'Paracetamol 500mg',
            dosage: 'قرصان',
            frequency: 'عند اللزوم',
            duration: '3 أيام',
          },
        ],
        issuedAt: '2026-12-14T10:00:00.000Z',
      },
    })
    expect(text).toContain('RX-20261214-123456')
    expect(text).toContain('Paracetamol 500mg')
    expect(text).toContain('LIC-991')
  })
})
