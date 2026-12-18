'use client'

import { useEffect, useState } from 'react'
import Image from 'next/image'
import QRCode from 'qrcode'
import { useTranslations } from 'next-intl'
import { useAppLocale } from '@/hooks/useAppLocale'
import {
  formatPrescriptionClipboardText,
  type ClinicalReportPayload,
} from '@/lib/medical-records/prescription'

export interface PrescriptionSheetRecord {
  id: string
  title: string
  createdAt: string
  doctor?: string | null
  doctorSpecialty?: string | null
  doctorLicense?: string | null
  doctorCity?: string | null
  doctorAddress?: string | null
  patientName?: string | null
  patientAllergies?: string[]
  patientBloodType?: string | null
  clinicalReport: ClinicalReportPayload
}

interface Props {
  record: PrescriptionSheetRecord | null
  onClose: () => void
}

export default function PrescriptionSheetModal({ record, onClose }: Props) {
  const { locale, dir, dateLocale } = useAppLocale()
  const t = useTranslations('medicalModals.rxSheet')
  const listSep = locale === 'ar' ? '، ' : ', '
  const [copied, setCopied] = useState(false)
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null)

  useEffect(() => {
    if (!record) {
      setQrDataUrl(null)
      return
    }
    let active = true
    const rxPayload = record.clinicalReport
    const issuedDay = new Date(rxPayload.issuedAt || record.createdAt).toISOString().slice(0, 10)
    const verifyText = [
      'MRI-RX',
      rxPayload.rxNumber,
      record.doctor ? `Dr: ${record.doctor}` : null,
      record.doctorLicense ? `Lic: ${record.doctorLicense}` : null,
      record.patientName ? `Patient: ${record.patientName}` : null,
      `Meds: ${rxPayload.medications.length}`,
      `Date: ${issuedDay}`,
    ]
      .filter(Boolean)
      .join(' | ')

    QRCode.toDataURL(verifyText, { width: 140, margin: 1 })
      .then((url) => {
        if (active) setQrDataUrl(url)
      })
      .catch(() => {
        if (active) setQrDataUrl(null)
      })

    return () => {
      active = false
    }
  }, [record])

  if (!record) return null
  const rx = record.clinicalReport

  async function handleCopy() {
    if (!record) return
    const text = formatPrescriptionClipboardText({
      doctorName: record.doctor,
      doctorSpecialty: record.doctorSpecialty,
      doctorLicense: record.doctorLicense,
      patientName: record.patientName,
      payload: rx,
    })
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2500)
    } catch {
      /* clipboard may be restricted in some webviews */
    }
  }

  return (
    <div className="fixed inset-0 z-[80] bg-black/75 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4 overflow-y-auto">
      <div className="w-full max-w-2xl my-auto">
        <div className="rx-no-print flex items-center justify-between gap-2 mb-3 px-1">
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => window.print()}
              className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-white text-xs sm:text-sm font-semibold transition-all"
            >
              {t('printBtn')}
            </button>
            <button
              type="button"
              onClick={() => void handleCopy()}
              className="px-3 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs sm:text-sm transition-all"
            >
              {copied ? t('copiedBtn') : t('copyBtn')}
            </button>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-slate-200 text-xs sm:text-sm"
          >
            {t('closeBtn')}
          </button>
        </div>

        <div
          id="rx-print-sheet"
          dir={dir}
          className="bg-white text-slate-900 rounded-2xl shadow-2xl border border-slate-200 p-5 sm:p-8 space-y-5"
        >
          {/* Header */}
          <div className="flex items-start justify-between gap-4 border-b-2 border-slate-900 pb-4">
            <div>
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-sky-700 text-white font-bold text-sm">
                  MRI
                </span>
                <div>
                  <h2 className="font-bold text-lg text-slate-900">
                    {rx.medications.length > 0 ? t('titleWithMeds') : t('titleReportOnly')}
                  </h2>
                  <p className="text-xs text-slate-500">{t('platformSubtitle')}</p>
                </div>
              </div>
            </div>
            <div className="text-end text-xs space-y-1">
              <p className="font-mono font-bold text-sky-800 bg-sky-50 border border-sky-200 px-2.5 py-1 rounded" dir="ltr">
                {rx.rxNumber}
              </p>
              <p className="text-slate-600">
                {t('dateLabel')}{' '}
                {new Date(rx.issuedAt || record.createdAt).toLocaleDateString(dateLocale, {
                  year: 'numeric',
                  month: 'long',
                  day: 'numeric',
                })}
              </p>
            </div>
          </div>

          {/* Doctor & Patient Info */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 space-y-1">
              <p className="text-xs font-semibold text-slate-500">{t('doctorSection')}</p>
              <p className="font-bold text-slate-900">{record.doctor ?? t('doctorFallback')}</p>
              {record.doctorSpecialty && (
                <p className="text-xs text-slate-700">{t('specialtyLabel', { value: record.doctorSpecialty })}</p>
              )}
              {record.doctorLicense && (
                <p className="text-xs text-slate-700 font-mono">
                  {t('licenseLabel', { value: record.doctorLicense })}
                </p>
              )}
              {(record.doctorCity || record.doctorAddress) && (
                <p className="text-xs text-slate-600">
                  {[record.doctorCity, record.doctorAddress].filter(Boolean).join(' — ')}
                </p>
              )}
            </div>

            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 space-y-1">
              <p className="text-xs font-semibold text-slate-500">{t('patientSection')}</p>
              <p className="font-bold text-slate-900">{record.patientName ?? t('patientFallback')}</p>
              {record.patientBloodType && (
                <p className="text-xs text-slate-700">{t('bloodTypeLabel', { value: record.patientBloodType })}</p>
              )}
              {record.patientAllergies && record.patientAllergies.length > 0 && (
                <p className="text-xs text-red-700 font-medium">
                  {t('allergyWarning', { value: record.patientAllergies.join(listSep) })}
                </p>
              )}
            </div>
          </div>

          {/* Diagnosis & Report */}
          <div className="space-y-3">
            <div className="rounded-xl border border-slate-200 p-3.5">
              <p className="text-xs font-semibold text-slate-500 mb-1">{t('diagnosisLabel')}</p>
              <p className="font-semibold text-slate-900 text-sm">{rx.diagnosis}</p>
            </div>

            {rx.report && (
              <div className="rounded-xl border border-slate-200 p-3.5">
                <p className="text-xs font-semibold text-slate-500 mb-1">{t('reportLabel')}</p>
                <p className="text-slate-800 text-sm whitespace-pre-line leading-relaxed">
                  {rx.report}
                </p>
              </div>
            )}
          </div>

          {/* Medications Table */}
          {rx.medications.length > 0 && (
            <div>
              <div className="flex items-center justify-between mb-2">
                <h3 className="font-bold text-slate-900 text-sm flex items-center gap-2">
                  <span className="font-serif italic text-sky-700 text-lg">Rx</span>
                  <span>{t('medsHeading')}</span>
                </h3>
                <span className="text-xs text-slate-500">{t('medsCount', { count: rx.medications.length })}</span>
              </div>
              <div className="overflow-x-auto border border-slate-300 rounded-xl">
                <table className="w-full text-start text-xs sm:text-sm border-collapse">
                  <thead>
                    <tr className="bg-slate-100 text-slate-700 border-b border-slate-300">
                      <th className="py-2.5 px-3 font-semibold">#</th>
                      <th className="py-2.5 px-3 font-semibold">{t('colMed')}</th>
                      <th className="py-2.5 px-3 font-semibold">{t('colDosage')}</th>
                      <th className="py-2.5 px-3 font-semibold">{t('colFrequency')}</th>
                      <th className="py-2.5 px-3 font-semibold">{t('colDuration')}</th>
                      <th className="py-2.5 px-3 font-semibold">{t('colNotes')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rx.medications.map((med, i) => (
                      <tr key={i} className="border-b border-slate-200 last:border-b-0">
                        <td className="py-2.5 px-3 font-mono text-slate-500">{i + 1}</td>
                        <td className="py-2.5 px-3 font-bold text-slate-900" dir="auto">
                          {med.name}
                        </td>
                        <td className="py-2.5 px-3 text-slate-800">{med.dosage}</td>
                        <td className="py-2.5 px-3 text-slate-800">{med.frequency}</td>
                        <td className="py-2.5 px-3 text-slate-800">{med.duration}</td>
                        <td className="py-2.5 px-3 text-slate-600">{med.instructions || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {rx.followUpNote && (
            <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-xs text-amber-900">
              <strong>{t('followUpLabel')}</strong> {rx.followUpNote}
            </div>
          )}

          {/* Footer / Digital Verification Stamp + QR */}
          <div className="pt-4 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-[11px] text-slate-500">
            <div className="space-y-1">
              <p>
                {t('footerNotice')}
              </p>
              <p className="font-mono text-slate-700 font-semibold">{t('refLabel', { value: rx.rxNumber })}</p>
            </div>
            {qrDataUrl && (
              <div className="flex items-center gap-2 self-end sm:self-center">
                <Image
                  src={qrDataUrl}
                  alt={rx.rxNumber}
                  width={84}
                  height={84}
                  unoptimized
                  className="w-[84px] h-[84px] rounded-lg border border-slate-300 p-1 bg-white shrink-0"
                />
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
