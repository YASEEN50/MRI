'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import type { ClinicalReportPayload } from '@/lib/medical-records/prescription'
import { useAppLocale } from '@/hooks/useAppLocale'
import PrescriptionSheetModal, {
  type PrescriptionSheetRecord,
} from '@/components/medical-records/PrescriptionSheetModal'

interface PatientInfo {
  id: string
  fullName: string
  dateOfBirth?: string | null
  gender?: string | null
  bloodType?: string | null
  allergies: string[]
  chronicDiseases: string[]
}

interface PatientRecordItem {
  id: string
  type: string
  title: string
  description?: string | null
  clinicalReport?: ClinicalReportPayload | null
  fileUrl?: string | null
  fileType?: string | null
  isMine: boolean
  createdAt: string
  doctor?: string | null
  doctorSpecialty?: string | null
  doctorLicense?: string | null
  doctorCity?: string | null
  doctorAddress?: string | null
  patientName?: string | null
  patientAllergies?: string[]
  patientBloodType?: string | null
}

interface Props {
  open: boolean
  onClose: () => void
  patientLabel?: string | null
  appointmentId?: string
  instantConsultId?: string
  chatRoomId?: string
}

const TYPE_ICONS: Record<string, string> = {
  PRESCRIPTION: '💊',
  LAB_RESULT: '🧪',
  RADIOLOGY_REPORT: '🩻',
  DIAGNOSIS: '🔬',
  DISCHARGE_SUMMARY: '📋',
  VACCINATION: '💉',
  OTHER: '📄',
}

function getAgeYears(dob?: string | null): number | null {
  if (!dob) return null
  const d = new Date(dob)
  if (Number.isNaN(d.getTime())) return null
  const age = Math.floor((Date.now() - d.getTime()) / (365.25 * 24 * 60 * 60 * 1000))
  return age >= 0 && age < 130 ? age : null
}

export default function PatientRecordsModal({
  open,
  onClose,
  patientLabel,
  appointmentId,
  instantConsultId,
  chatRoomId,
}: Props) {
  const { locale, dir, dateLocale } = useAppLocale()
  const t = useTranslations('medicalModals.records')
  const listSep = locale === 'ar' ? '، ' : ', '
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [patient, setPatient] = useState<PatientInfo | null>(null)
  const [records, setRecords] = useState<PatientRecordItem[]>([])
  const [tab, setTab] = useState<'all' | 'rx' | 'labs'>('all')
  const [activeRx, setActiveRx] = useState<PrescriptionSheetRecord | null>(null)

  useEffect(() => {
    if (!open) return
    const params = new URLSearchParams()
    if (appointmentId) params.set('appointmentId', appointmentId)
    else if (instantConsultId) params.set('instantConsultId', instantConsultId)
    else if (chatRoomId) params.set('chatRoomId', chatRoomId)
    else return

    let active = true
    setLoading(true)
    setError('')
    setTab('all')
    fetch(`/api/doctor/patient-records?${params.toString()}`)
      .then((r) => r.json())
      .then((res) => {
        if (!active) return
        if (!res?.success || res?.data?.error) {
          setError(res?.error?.message ?? res?.data?.message ?? t('loadError'))
          return
        }
        setPatient(res.data.patient ?? null)
        setRecords(res.data.records ?? [])
      })
      .catch(() => {
        if (active) setError(t('connectionError'))
      })
      .finally(() => {
        if (active) setLoading(false)
      })

    return () => {
      active = false
    }
  }, [open, appointmentId, instantConsultId, chatRoomId, t])

  if (!open) return null

  const filtered = records.filter((r) => {
    if (tab === 'rx') return !!r.clinicalReport || r.type === 'PRESCRIPTION' || r.type === 'DIAGNOSIS'
    if (tab === 'labs') return r.type === 'LAB_RESULT' || r.type === 'RADIOLOGY_REPORT' || !!r.fileUrl
    return true
  })

  const age = getAgeYears(patient?.dateOfBirth)
  const ageLabel = age !== null ? t('ageYears', { age }) : null

  const getTypeLabel = (type: string) => {
    const key = type in TYPE_ICONS ? type : 'OTHER'
    return {
      icon: TYPE_ICONS[key] ?? TYPE_ICONS.OTHER,
      label: t(`types.${key}`),
    }
  }

  return (
    <>
      <div className="fixed inset-0 z-[70] bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4">
        <div
          dir={dir}
          className="bg-slate-900 border border-white/10 rounded-2xl w-full max-w-3xl max-h-[90vh] overflow-y-auto shadow-2xl"
        >
          <div className="sticky top-0 z-10 bg-slate-900/95 backdrop-blur border-b border-white/10 px-5 py-4 flex items-center justify-between gap-3">
            <div>
              <h3 className="text-white font-bold text-base">{t('title')}</h3>
              <p className="text-slate-400 text-xs mt-0.5">
                {patient?.fullName ?? patientLabel ?? t('subtitleFallback')}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="text-slate-400 hover:text-white px-2 py-1 text-lg"
              aria-label={t('closeAria')}
            >
              ✕
            </button>
          </div>

          {loading ? (
            <div className="py-16 flex justify-center">
              <div className="animate-spin w-8 h-8 border-2 border-emerald-500 border-t-transparent rounded-full" />
            </div>
          ) : error ? (
            <div className="p-6 text-center">
              <p className="text-red-400 text-sm">{error}</p>
            </div>
          ) : (
            <div className="p-5 space-y-5">
              {patient && (
                <div className="rounded-2xl bg-white/[0.03] border border-white/10 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-white font-semibold text-sm">{patient.fullName}</p>
                      <p className="text-slate-400 text-xs mt-0.5">
                        {[
                          ageLabel,
                          patient.gender === 'MALE'
                            ? t('male')
                            : patient.gender === 'FEMALE'
                              ? t('female')
                              : patient.gender,
                        ]
                          .filter(Boolean)
                          .join(' · ') || t('patientDataFallback')}
                      </p>
                    </div>
                    {patient.bloodType && (
                      <span className="px-3 py-1 rounded-full bg-red-500/15 border border-red-500/30 text-red-300 text-xs font-semibold">
                        {t('bloodType', { type: patient.bloodType })}
                      </span>
                    )}
                  </div>

                  {patient.allergies.length > 0 && (
                    <div className="rounded-xl bg-red-500/10 border border-red-500/25 px-3.5 py-2 text-xs text-red-200">
                      <strong>{t('allergiesLabel')}</strong> {patient.allergies.join(listSep)}
                    </div>
                  )}

                  {patient.chronicDiseases.length > 0 && (
                    <div className="rounded-xl bg-amber-500/10 border border-amber-500/25 px-3.5 py-2 text-xs text-amber-200">
                      <strong>{t('chronicLabel')}</strong> {patient.chronicDiseases.join(listSep)}
                    </div>
                  )}
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2">
                {[
                  { key: 'all' as const, label: t('tabAll', { count: records.length }) },
                  { key: 'rx' as const, label: t('tabRx') },
                  { key: 'labs' as const, label: t('tabLabs') },
                ].map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => setTab(item.key)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-medium border transition-all ${
                      tab === item.key
                        ? 'bg-emerald-500/20 border-emerald-500/35 text-emerald-300'
                        : 'bg-white/5 border-white/10 text-slate-400 hover:bg-white/10'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              {filtered.length === 0 ? (
                <div className="text-center py-12 rounded-2xl bg-white/[0.02] border border-white/[0.06]">
                  <p className="text-3xl mb-2">📋</p>
                  <p className="text-slate-400 text-sm">
                    {t('empty')}
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {filtered.map((rec) => {
                    const meta = getTypeLabel(rec.type)
                    return (
                      <div
                        key={rec.id}
                        className="rounded-2xl bg-white/[0.03] border border-white/[0.08] p-4 space-y-2.5"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="flex items-center gap-2.5">
                            <span className="text-xl">{meta.icon}</span>
                            <div>
                              <p className="text-white font-medium text-sm">{rec.title}</p>
                              <p className="text-slate-400 text-xs">
                                {meta.label} · {new Date(rec.createdAt).toLocaleDateString(dateLocale)}
                                {rec.doctor ? ` · ${rec.doctor}` : ` · ${t('uploadedByPatient')}`}
                              </p>
                            </div>
                          </div>
                          {rec.isMine && (
                            <span className="text-[11px] px-2 py-0.5 rounded-full bg-purple-500/15 border border-purple-500/25 text-purple-300">
                              {t('byYou')}
                            </span>
                          )}
                        </div>

                        {rec.clinicalReport ? (
                          <div className="rounded-xl bg-white/[0.02] border border-white/[0.06] p-3 space-y-1.5 text-xs">
                            <p className="text-slate-200 font-medium">
                              {t('diagnosisLabel', { diagnosis: rec.clinicalReport.diagnosis })}
                            </p>
                            {rec.clinicalReport.report && (
                              <p className="text-slate-400 whitespace-pre-line">
                                {rec.clinicalReport.report}
                              </p>
                            )}
                            {rec.clinicalReport.medications.length > 0 && (
                              <p className="text-emerald-300">
                                {t('medicationsLabel', { count: rec.clinicalReport.medications.length })}{' '}
                                {rec.clinicalReport.medications.map((m) => m.name).join(listSep)}
                              </p>
                            )}
                          </div>
                        ) : (
                          rec.description && (
                            <p className="text-slate-300 text-xs whitespace-pre-line">
                              {rec.description}
                            </p>
                          )
                        )}

                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          {rec.clinicalReport && (
                            <button
                              type="button"
                              onClick={() =>
                                setActiveRx({ ...rec, clinicalReport: rec.clinicalReport! })
                              }
                              className="px-3 py-1.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-300 text-xs font-medium"
                            >
                              {t('viewRxBtn')}
                            </button>
                          )}
                          {rec.fileUrl && (
                            <a
                              href={rec.fileUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="px-3 py-1.5 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/30 text-sky-300 text-xs font-medium"
                            >
                              {t('openFileBtn')}
                            </a>
                          )}
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
      <PrescriptionSheetModal record={activeRx} onClose={() => setActiveRx(null)} />
    </>
  )
}
