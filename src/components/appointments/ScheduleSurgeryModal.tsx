'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { DashboardIcon } from '@/components/dashboard/DashboardIcon'

export default function ScheduleSurgeryModal({
  open,
  clientUserId,
  patientLabel,
  defaultDoctorId,
  defaultFacilityId,
  onClose,
  onScheduled,
}: {
  open: boolean
  clientUserId: string
  patientLabel?: string
  defaultDoctorId?: string
  defaultFacilityId?: string
  onClose: () => void
  onScheduled: () => void
}) {
  const ts = useTranslations('appointment.surgery')
  const [procedureName, setProcedureName] = useState('')
  const [department, setDepartment] = useState('')
  const [scheduledDate, setScheduledDate] = useState('')
  const [scheduledTime, setScheduledTime] = useState('09:00')
  const [duration, setDuration] = useState('120')
  const [stayDays, setStayDays] = useState('3')
  const [preOpRequirements, setPreOpRequirements] = useState('')
  const [notes, setNotes] = useState('')
  const [clearedToTravel, setClearedToTravel] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  if (!open) return null

  const minDate = new Date(Date.now() + 86400000).toISOString().slice(0, 10)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!procedureName.trim() || !scheduledDate || !scheduledTime) {
      setError(ts('requiredFieldsError'))
      return
    }
    setSaving(true)
    setError('')
    try {
      const iso = new Date(`${scheduledDate}T${scheduledTime}:00`).toISOString()
      const res = await fetch('/api/appointments/surgery', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientUserId,
          doctorId: defaultDoctorId ?? null,
          facilityId: defaultFacilityId ?? null,
          scheduledAt: iso,
          duration: Number(duration) || 120,
          procedureName: procedureName.trim(),
          hospitalDepartment: department.trim() || null,
          preOpRequirements: preOpRequirements.trim() || null,
          estimatedStayDays: stayDays ? Number(stayDays) : null,
          notes: notes.trim() || null,
          clearedToTravel,
        }),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok || data?.success === false) {
        setError(data?.error?.message ?? ts('saveError'))
        return
      }
      setProcedureName('')
      setDepartment('')
      setScheduledDate('')
      setPreOpRequirements('')
      setNotes('')
      setClearedToTravel(false)
      onScheduled()
      onClose()
    } catch {
      setError(ts('saveError'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <div className="w-full max-w-lg rounded-2xl border border-white/10 bg-slate-900 p-6 shadow-2xl max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between gap-3 mb-4">
          <div className="flex items-center gap-2 text-rose-300">
            <DashboardIcon name="plane" className="w-5 h-5" />
            <h2 className="text-lg font-bold text-white">{ts('scheduleModalTitle')}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-white p-1"
            aria-label={ts('cancelBtn')}
          >
            <DashboardIcon name="x" className="w-5 h-5" />
          </button>
        </div>

        {patientLabel && (
          <p className="text-xs text-slate-400 mb-4">
            {ts('patientLabel')}: <span className="text-white font-medium">{patientLabel}</span>
          </p>
        )}

        {error && (
          <div className="mb-3 rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">
            {error}
          </div>
        )}

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
          <div>
            <label className="block text-xs text-slate-300 mb-1">{ts('procedureLabel')} *</label>
            <input
              type="text"
              required
              value={procedureName}
              onChange={(e) => setProcedureName(e.target.value)}
              placeholder={ts('procedurePlaceholder')}
              className="w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-rose-500/50 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-slate-300 mb-1">{ts('surgeryDateLabel')} *</label>
              <input
                type="date"
                required
                min={minDate}
                value={scheduledDate}
                onChange={(e) => setScheduledDate(e.target.value)}
                dir="ltr"
                className="w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm text-white"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">{ts('surgeryTimeLabel')} *</label>
              <input
                type="time"
                required
                value={scheduledTime}
                onChange={(e) => setScheduledTime(e.target.value)}
                dir="ltr"
                className="w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm text-white"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs text-slate-300 mb-1">{ts('departmentLabel')}</label>
              <input
                type="text"
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
                className="w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm text-white"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">{ts('durationMinLabel')}</label>
              <input
                type="number"
                min={30}
                max={480}
                value={duration}
                onChange={(e) => setDuration(e.target.value)}
                className="w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm text-white"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">{ts('stayDaysLabel')}</label>
              <input
                type="number"
                min={1}
                max={180}
                value={stayDays}
                onChange={(e) => setStayDays(e.target.value)}
                className="w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm text-white"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs text-slate-300 mb-1">{ts('preOpLabel')}</label>
            <textarea
              rows={3}
              value={preOpRequirements}
              onChange={(e) => setPreOpRequirements(e.target.value)}
              placeholder={ts('preOpPlaceholder')}
              className="w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm text-white placeholder-slate-500 resize-none"
            />
          </div>

          <div>
            <label className="block text-xs text-slate-300 mb-1">{ts('travelNotesLabel')}</label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={ts('travelNotesPlaceholder')}
              className="w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm text-white placeholder-slate-500 resize-none"
            />
          </div>

          <label className="flex items-center gap-2 text-xs text-slate-300 pt-1 cursor-pointer">
            <input
              type="checkbox"
              checked={clearedToTravel}
              onChange={(e) => setClearedToTravel(e.target.checked)}
              className="rounded border-white/20 bg-white/5 text-emerald-500"
            />
            <span>{ts('clearToTravelCheckbox')}</span>
          </label>

          <div className="flex justify-end gap-2 pt-3">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 text-sm"
            >
              {ts('cancelBtn')}
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-sm font-semibold disabled:opacity-50"
            >
              {saving ? '...' : ts('confirmScheduleBtn')}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
