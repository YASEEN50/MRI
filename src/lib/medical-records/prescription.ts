import { z } from 'zod'

export const MedicationItemSchema = z.object({
  name: z.string().trim().min(1).max(200),
  dosage: z.string().trim().min(1).max(120),
  frequency: z.string().trim().min(1).max(120),
  duration: z.string().trim().min(1).max(120),
  instructions: z.string().trim().max(300).optional(),
})

export const ClinicalReportInputSchema = z.object({
  appointmentId: z.string().uuid().optional(),
  instantConsultId: z.string().uuid().optional(),
  chatRoomId: z.string().uuid().optional(),
  title: z.string().trim().min(2).max(200).optional(),
  diagnosis: z.string().trim().min(2).max(500),
  report: z.string().trim().max(4000).optional().default(''),
  medications: z.array(MedicationItemSchema).max(25).default([]),
  followUpNote: z.string().trim().max(1000).optional(),
})

export type PrescriptionMedication = z.infer<typeof MedicationItemSchema>

export interface ClinicalReportPayload {
  __v: 1
  kind: 'CLINICAL_REPORT'
  rxNumber: string
  diagnosis: string
  report: string
  medications: PrescriptionMedication[]
  instantConsultId?: string
  followUpNote?: string
  issuedAt: string
}

export function generateRxNumber(recordId: string, date = new Date()): string {
  const y = date.getUTCFullYear()
  const m = String(date.getUTCMonth() + 1).padStart(2, '0')
  const d = String(date.getUTCDate()).padStart(2, '0')
  const suffix = recordId.replace(/[^a-zA-Z0-9]/g, '').slice(0, 6).toUpperCase() || '000000'
  return `RX-${y}${m}${d}-${suffix}`
}

export function serializeClinicalReport(payload: ClinicalReportPayload): string {
  return JSON.stringify(payload)
}

export function parseClinicalReport(raw: string | null | undefined): ClinicalReportPayload | null {
  if (!raw) return null
  const trimmed = raw.trim()
  if (!trimmed.startsWith('{')) return null
  try {
    const parsed = JSON.parse(trimmed) as Partial<ClinicalReportPayload>
    if (parsed.__v !== 1 || parsed.kind !== 'CLINICAL_REPORT') return null
    if (typeof parsed.diagnosis !== 'string') return null
    const meds = Array.isArray(parsed.medications)
      ? parsed.medications.filter(
          (m): m is PrescriptionMedication =>
            !!m &&
            typeof m.name === 'string' &&
            typeof m.dosage === 'string' &&
            typeof m.frequency === 'string' &&
            typeof m.duration === 'string',
        )
      : []
    return {
      __v: 1,
      kind: 'CLINICAL_REPORT',
      rxNumber: typeof parsed.rxNumber === 'string' ? parsed.rxNumber : 'RX-MRI',
      diagnosis: parsed.diagnosis,
      report: typeof parsed.report === 'string' ? parsed.report : '',
      medications: meds,
      instantConsultId:
        typeof parsed.instantConsultId === 'string' ? parsed.instantConsultId : undefined,
      followUpNote: typeof parsed.followUpNote === 'string' ? parsed.followUpNote : undefined,
      issuedAt: typeof parsed.issuedAt === 'string' ? parsed.issuedAt : new Date().toISOString(),
    }
  } catch {
    return null
  }
}

export function formatPrescriptionClipboardText(params: {
  doctorName?: string | null
  doctorSpecialty?: string | null
  doctorLicense?: string | null
  patientName?: string | null
  payload: ClinicalReportPayload
}): string {
  const { doctorName, doctorSpecialty, doctorLicense, patientName, payload } = params
  const lines: string[] = [
    `وصفة طبية / تقرير معاينة — منصة MRI`,
    `رقم الوصفة: ${payload.rxNumber}`,
    `التاريخ: ${new Date(payload.issuedAt).toLocaleDateString('ar-SA')}`,
  ]
  if (doctorName) {
    lines.push(
      `الطبيب: ${doctorName}${doctorSpecialty ? ` (${doctorSpecialty})` : ''}${doctorLicense ? ` — ترخيص: ${doctorLicense}` : ''}`,
    )
  }
  if (patientName) lines.push(`المريض: ${patientName}`)
  lines.push(`التشخيص: ${payload.diagnosis}`)
  if (payload.report) lines.push(`التقرير: ${payload.report}`)
  if (payload.medications.length > 0) {
    lines.push('--- الأدوية ---')
    payload.medications.forEach((m, i) => {
      const note = m.instructions ? ` (${m.instructions})` : ''
      lines.push(`${i + 1}. ${m.name} — ${m.dosage} | ${m.frequency} | لمدة ${m.duration}${note}`)
    })
  }
  if (payload.followUpNote) lines.push(`ملاحظة المتابعة: ${payload.followUpNote}`)
  return lines.join('\n')
}
