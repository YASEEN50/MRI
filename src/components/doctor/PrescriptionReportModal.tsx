'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { useAppLocale } from '@/hooks/useAppLocale'
import type { PrescriptionMedication } from '@/lib/medical-records/prescription'

interface Props {
  open: boolean
  onClose: () => void
  onSaved?: (recordId: string) => void
  patientLabel?: string | null
  appointmentId?: string
  instantConsultId?: string
  chatRoomId?: string
  /** 'page' renders the same form inline on its stable route instead of an overlay. */
  variant?: 'modal' | 'page'
}

const EMPTY_MED = (): PrescriptionMedication => ({
  name: '',
  dosage: '',
  frequency: '',
  duration: '',
  instructions: '',
})

export default function PrescriptionReportModal({
  open,
  onClose,
  onSaved,
  patientLabel,
  appointmentId,
  instantConsultId,
  chatRoomId,
  variant = 'modal',
}: Props) {
  const isPage = variant === 'page'
  const t = useTranslations('medicalModals.rxForm')
  const tx = useTranslations('doctorScheduleExtra')
  const { dir } = useAppLocale()
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [existingRxNumber, setExistingRxNumber] = useState<string | null>(null)
  const [diagnosis, setDiagnosis] = useState('')
  const [report, setReport] = useState('')
  const [followUpNote, setFollowUpNote] = useState('')
  const [medications, setMedications] = useState<PrescriptionMedication[]>([EMPTY_MED()])
  const [saved, setSaved] = useState(false)

  useEffect(() => {
    if (!open) return
    setError('')
    setSaved(false)
    setExistingRxNumber(null)
    setDiagnosis('')
    setReport('')
    setFollowUpNote('')
    setMedications([EMPTY_MED()])

    const params = new URLSearchParams()
    if (appointmentId) params.set('appointmentId', appointmentId)
    else if (instantConsultId) params.set('instantConsultId', instantConsultId)
    else if (chatRoomId) params.set('chatRoomId', chatRoomId)
    else return

    let active = true
    setLoading(true)
    fetch(`/api/doctor/prescriptions?${params.toString()}`)
      .then((r) => r.json())
      .then((res) => {
        if (!active) return
        const existing = res?.data
        if (existing?.clinicalReport) {
          const cr = existing.clinicalReport
          setExistingRxNumber(cr.rxNumber ?? null)
          setDiagnosis(cr.diagnosis ?? '')
          setReport(cr.report ?? '')
          setFollowUpNote(cr.followUpNote ?? '')
          setMedications(
            Array.isArray(cr.medications) && cr.medications.length > 0
              ? cr.medications
              : [EMPTY_MED()],
          )
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false)
      })

    return () => {
      active = false
    }
  }, [open, appointmentId, instantConsultId, chatRoomId])

  if (!open) return null

  function updateMed(index: number, field: keyof PrescriptionMedication, value: string) {
    setMedications((prev) =>
      prev.map((m, i) => (i === index ? { ...m, [field]: value } : m)),
    )
  }

  function addMedRow() {
    if (medications.length >= 25) return
    setMedications((prev) => [...prev, EMPTY_MED()])
  }

  function removeMedRow(index: number) {
    setMedications((prev) => prev.filter((_, i) => i !== index))
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    if (diagnosis.trim().length < 2) {
      setError(t('diagnosisRequired'))
      return
    }

    const filledMeds = medications
      .map((m) => ({
        name: m.name.trim(),
        dosage: m.dosage.trim() || t('defaults.dosage'),
        frequency: m.frequency.trim() || t('defaults.frequency'),
        duration: m.duration.trim() || t('defaults.duration'),
        instructions: m.instructions?.trim() || undefined,
      }))
      .filter((m) => m.name.length > 0)

    setSaving(true)
    try {
      const res = await fetch('/api/doctor/prescriptions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          appointmentId,
          instantConsultId,
          chatRoomId,
          diagnosis: diagnosis.trim(),
          report: report.trim(),
          followUpNote: followUpNote.trim() || undefined,
          medications: filledMeds,
        }),
      })
      const data = await res.json()
      if (!res.ok || !data?.success || data?.data?.error) {
        setError(data?.error?.message ?? data?.data?.message ?? data?.message ?? t('saveError'))
        return
      }
      onSaved?.(data.data.id)
      if (isPage) {
        // Stay on the stable prescription route so it can be reopened/edited;
        // the page's back button returns to the exact origin.
        setSaved(true)
        setExistingRxNumber(data.data.rxNumber ?? existingRxNumber)
      } else {
        onClose()
      }
    } catch {
      setError(t('connectionError'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div
      className={
        isPage
          ? 'w-full'
          : 'fixed inset-0 z-[70] bg-black/70 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4'
      }
    >
      <div
        dir={dir}
        className={
          isPage
            ? 'bg-slate-900 border border-white/10 rounded-2xl w-full shadow-2xl'
            : 'bg-slate-900 border border-white/10 rounded-2xl w-full max-w-2xl max-h-[92vh] overflow-y-auto shadow-2xl'
        }
      >
        <div className="sticky top-0 z-10 bg-slate-900/95 backdrop-blur border-b border-white/10 px-5 py-4 flex items-center justify-between gap-3">
          <div>
            <h3 className="text-white font-bold text-base">
              💊 {existingRxNumber ? t('titleEdit') : t('titleCreate')}
            </h3>
            <p className="text-slate-400 text-xs mt-0.5">
              {patientLabel ? t('patientLabel', { name: patientLabel }) : t('subtitleDefault')}
              {existingRxNumber ? ` · ${existingRxNumber}` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className={isPage ? 'text-slate-300 hover:text-white px-3 py-1.5 rounded-lg bg-white/5 border border-white/10 text-sm' : 'text-slate-400 hover:text-white px-2 py-1 text-lg'}
            aria-label={t('closeAria')}
          >
            {isPage ? tx('rxPageBack') : '✕'}
          </button>
        </div>

        {loading ? (
          <div className="py-16 flex justify-center">
            <div className="animate-spin w-8 h-8 border-2 border-emerald-500 border-t-transparent rounded-full" />
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="p-5 space-y-5">
            {saved && (
              <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-emerald-300 text-sm">
                {tx('rxSavedToast')}
              </div>
            )}
            {error && (
              <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/20 text-red-400 text-sm">
                {error}
              </div>
            )}

            <div>
              <label className="block text-slate-300 text-sm font-medium mb-1.5">
                {t('diagnosisLabel')}
              </label>
              <input
                type="text"
                value={diagnosis}
                onChange={(e) => setDiagnosis(e.target.value)}
                placeholder={t('diagnosisPlaceholder')}
                required
                className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-white text-sm focus:outline-none focus:border-emerald-500/50"
              />
            </div>

            <div>
              <label className="block text-slate-300 text-sm font-medium mb-1.5">
                {t('reportLabel')}
              </label>
              <textarea
                value={report}
                onChange={(e) => setReport(e.target.value)}
                rows={3}
                placeholder={t('reportPlaceholder')}
                className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-white text-sm focus:outline-none focus:border-emerald-500/50 resize-none"
              />
            </div>

            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <label className="text-slate-200 text-sm font-medium">
                    {t('medsLabel')}
                  </label>
                  <p className="text-slate-500 text-xs">
                    {t('medsHint')}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={addMedRow}
                  className="px-3 py-1.5 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-xs font-medium hover:bg-emerald-500/25"
                >
                  {t('addMedBtn')}
                </button>
              </div>

              <div className="space-y-3">
                {medications.map((med, idx) => (
                  <div
                    key={idx}
                    className="p-3.5 rounded-xl bg-white/[0.03] border border-white/10 space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-emerald-400">
                        {t('medItemTitle', { index: idx + 1 })}
                      </span>
                      {medications.length > 1 && (
                        <button
                          type="button"
                          onClick={() => removeMedRow(idx)}
                          className="text-xs text-red-400 hover:text-red-300"
                        >
                          {t('removeMedBtn')}
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <input
                        type="text"
                        value={med.name}
                        onChange={(e) => updateMed(idx, 'name', e.target.value)}
                        placeholder={t('medNamePlaceholder')}
                        className="bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-white text-xs focus:outline-none focus:border-emerald-500/50"
                      />
                      <input
                        type="text"
                        value={med.dosage}
                        onChange={(e) => updateMed(idx, 'dosage', e.target.value)}
                        placeholder={t('medDosagePlaceholder')}
                        className="bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-white text-xs focus:outline-none focus:border-emerald-500/50"
                      />
                      <input
                        type="text"
                        value={med.frequency}
                        onChange={(e) => updateMed(idx, 'frequency', e.target.value)}
                        placeholder={t('medFrequencyPlaceholder')}
                        className="bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-white text-xs focus:outline-none focus:border-emerald-500/50"
                      />
                      <input
                        type="text"
                        value={med.duration}
                        onChange={(e) => updateMed(idx, 'duration', e.target.value)}
                        placeholder={t('medDurationPlaceholder')}
                        className="bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-white text-xs focus:outline-none focus:border-emerald-500/50"
                      />
                    </div>
                    <input
                      type="text"
                      value={med.instructions ?? ''}
                      onChange={(e) => updateMed(idx, 'instructions', e.target.value)}
                      placeholder={t('medInstructionsPlaceholder')}
                      className="w-full bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-white text-xs focus:outline-none focus:border-emerald-500/50"
                    />
                  </div>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-slate-300 text-sm font-medium mb-1.5">
                {t('followUpLabel')}
              </label>
              <input
                type="text"
                value={followUpNote}
                onChange={(e) => setFollowUpNote(e.target.value)}
                placeholder={t('followUpPlaceholder')}
                className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-white text-sm focus:outline-none focus:border-emerald-500/50"
              />
            </div>

            <div className="flex gap-3 pt-2">
              <button
                type="submit"
                disabled={saving}
                className="flex-1 py-3 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-400 hover:to-teal-500 disabled:opacity-50 text-white font-semibold text-sm transition-all"
              >
                {saving
                  ? t('savingBtn')
                  : existingRxNumber
                    ? t('submitEditBtn')
                    : t('submitCreateBtn')}
              </button>
              <button
                type="button"
                onClick={onClose}
                className="px-5 py-3 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-slate-300 text-sm"
              >
                {isPage ? tx('rxPageBack') : t('cancelBtn')}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  )
}
