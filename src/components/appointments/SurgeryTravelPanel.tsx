'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { DashboardIcon } from '@/components/dashboard/DashboardIcon'
import type { Appointment } from '@/hooks/useAppointments'

const TRAVEL_STYLES: Record<string, string> = {
  PENDING_PREP: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  READY_TO_TRAVEL: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
  CONFIRMED_TRAVEL: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  ARRIVED: 'bg-teal-500/15 text-teal-200 border-teal-500/30',
}

export function AppointmentPurposeBadge({ purpose }: { purpose?: string | null }) {
  const ts = useTranslations('appointment.surgery')
  if (!purpose || purpose === 'CONSULTATION') return null

  const badgeStyle =
    purpose === 'SURGERY'
      ? 'bg-rose-500/15 text-rose-300 border-rose-500/30'
      : purpose === 'DIAGNOSTIC'
        ? 'bg-purple-500/15 text-purple-300 border-purple-500/30'
        : 'bg-sky-500/15 text-sky-300 border-sky-500/30'

  const labelKey =
    purpose === 'SURGERY'
      ? 'purpose.SURGERY'
      : purpose === 'DIAGNOSTIC'
        ? 'purpose.DIAGNOSTIC'
        : 'purpose.FOLLOW_UP'

  return (
    <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 text-xs font-medium rounded-full border ${badgeStyle}`}>
      {purpose === 'SURGERY' && <DashboardIcon name="plane" className="w-3 h-3" />}
      {ts(labelKey as 'purpose.SURGERY')}
    </span>
  )
}

export default function SurgeryTravelPanel({
  apt,
  mode,
  dateLocale,
  onUpdated,
}: {
  apt: Appointment
  mode: 'patient' | 'provider'
  dateLocale: string
  onUpdated?: () => void
}) {
  const ts = useTranslations('appointment.surgery')
  const [editing, setEditing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const [travelStatus, setTravelStatus] = useState(apt.travelStatus ?? 'PENDING_PREP')
  const [arrivalDate, setArrivalDate] = useState(
    apt.travelArrivalDate ? apt.travelArrivalDate.slice(0, 10) : '',
  )
  const [travelNotes, setTravelNotes] = useState(apt.travelNotes ?? '')
  const [procedureName, setProcedureName] = useState(apt.procedureName ?? '')
  const [department, setDepartment] = useState(apt.hospitalDepartment ?? '')
  const [preOp, setPreOp] = useState(apt.preOpRequirements ?? '')
  const [stayDays, setStayDays] = useState(
    apt.estimatedStayDays != null ? String(apt.estimatedStayDays) : '',
  )

  if (apt.purpose !== 'SURGERY') return null

  const isOpen = !['CANCELLED', 'COMPLETED', 'NO_SHOW'].includes(apt.status)
  const currentTravel = apt.travelStatus ?? 'PENDING_PREP'
  const locationParts = [apt.surgeryCity, apt.surgeryCountry].filter(Boolean).join(', ')

  async function saveUpdate(overrideStatus?: string) {
    setSaving(true)
    setError('')
    try {
      const targetStatus = overrideStatus ?? travelStatus
      const payload: Record<string, unknown> = {
        travelNotes: travelNotes.trim() || null,
        travelArrivalDate: arrivalDate ? new Date(`${arrivalDate}T09:00:00.000Z`).toISOString() : null,
      }
      if (mode === 'provider') {
        payload.travelStatus = targetStatus
        payload.procedureName = procedureName.trim() || null
        payload.hospitalDepartment = department.trim() || null
        payload.preOpRequirements = preOp.trim() || null
        payload.estimatedStayDays = stayDays ? Number(stayDays) : null
      } else if (overrideStatus === 'CONFIRMED_TRAVEL') {
        payload.travelStatus = 'CONFIRMED_TRAVEL'
      }

      const res = await fetch(`/api/appointments/${apt.id}/travel`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok || data?.success === false) {
        setError(data?.error?.message ?? ts('saveError'))
        return
      }
      setEditing(false)
      onUpdated?.()
    } catch {
      setError(ts('saveError'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="mt-3 rounded-xl border border-rose-500/20 bg-rose-500/[0.05] p-3.5 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-rose-200">
            <DashboardIcon name="plane" className="w-3.5 h-3.5" />
            {ts('panelTitle')}
          </span>
          <span
            className={`px-2 py-0.5 text-[11px] font-medium rounded-full border ${TRAVEL_STYLES[currentTravel] ?? 'bg-slate-500/15 text-slate-300 border-slate-500/30'}`}
          >
            {ts(`travelStatus.${currentTravel}` as 'travelStatus.PENDING_PREP')}
          </span>
        </div>
        {isOpen && (
          <button
            type="button"
            onClick={() => {
              setError('')
              setEditing((v) => !v)
            }}
            className="text-xs text-sky-300 hover:text-sky-200 transition-colors"
          >
            {editing ? ts('cancelBtn') : mode === 'provider' ? ts('manageTravelBtn') : ts('updateTravelBtn')}
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs text-slate-300">
        {apt.procedureName && (
          <p>
            <span className="text-slate-500">{ts('procedureLabel')}: </span>
            <span className="text-white font-medium">{apt.procedureName}</span>
          </p>
        )}
        {locationParts && (
          <p>
            <span className="text-slate-500">{ts('destinationLabel')}: </span>
            <span>{locationParts}</span>
          </p>
        )}
        {apt.hospitalDepartment && (
          <p>
            <span className="text-slate-500">{ts('departmentLabel')}: </span>
            <span>{apt.hospitalDepartment}</span>
          </p>
        )}
        {apt.estimatedStayDays != null && (
          <p>
            <span className="text-slate-500">{ts('stayDaysLabel')}: </span>
            <span>{ts('stayDaysValue', { days: apt.estimatedStayDays })}</span>
          </p>
        )}
        {apt.travelArrivalDate && (
          <p>
            <span className="text-slate-500">{ts('arrivalDateLabel')}: </span>
            <span>
              {new Date(apt.travelArrivalDate).toLocaleDateString(dateLocale, {
                year: 'numeric',
                month: 'short',
                day: 'numeric',
              })}
            </span>
          </p>
        )}
      </div>

      {apt.preOpRequirements && (
        <div className="rounded-lg bg-slate-950/50 border border-white/5 px-3 py-2 text-xs">
          <p className="text-amber-300 font-medium mb-0.5">{ts('preOpLabel')}</p>
          <p className="text-slate-300 whitespace-pre-line">{apt.preOpRequirements}</p>
        </div>
      )}

      {apt.travelNotes && (
        <p className="text-xs text-slate-400">
          <span className="text-slate-500">{ts('travelNotesLabel')}: </span>
          {apt.travelNotes}
        </p>
      )}

      {mode === 'patient' && isOpen && currentTravel === 'READY_TO_TRAVEL' && !editing && (
        <button
          type="button"
          disabled={saving}
          onClick={() => void saveUpdate('CONFIRMED_TRAVEL')}
          className="mt-1 px-3 py-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-emerald-300 text-xs font-medium disabled:opacity-50"
        >
          {saving ? '...' : ts('confirmTravelBtn')}
        </button>
      )}

      {mode === 'patient' && isOpen && currentTravel === 'PENDING_PREP' && !editing && (
        <p className="text-[11px] text-amber-300/80">{ts('awaitingClearanceHint')}</p>
      )}

      {error && <p className="text-xs text-red-400">{error}</p>}

      {editing && (
        <div className="mt-2 pt-2 border-t border-white/10 space-y-2.5">
          {mode === 'provider' && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">{ts('travelStatusLabel')}</label>
                  <select
                    value={travelStatus}
                    onChange={(e) => setTravelStatus(e.target.value)}
                    className="w-full bg-slate-950 border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-white"
                  >
                    {['PENDING_PREP', 'READY_TO_TRAVEL', 'CONFIRMED_TRAVEL', 'ARRIVED'].map((st) => (
                      <option key={st} value={st} className="bg-slate-900">
                        {ts(`travelStatus.${st}` as 'travelStatus.PENDING_PREP')}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">{ts('stayDaysLabel')}</label>
                  <input
                    type="number"
                    min={1}
                    max={180}
                    value={stayDays}
                    onChange={(e) => setStayDays(e.target.value)}
                    className="w-full bg-slate-950 border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-white"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">{ts('procedureLabel')}</label>
                  <input
                    type="text"
                    value={procedureName}
                    onChange={(e) => setProcedureName(e.target.value)}
                    className="w-full bg-slate-950 border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">{ts('departmentLabel')}</label>
                  <input
                    type="text"
                    value={department}
                    onChange={(e) => setDepartment(e.target.value)}
                    className="w-full bg-slate-950 border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-white"
                  />
                </div>
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">{ts('preOpLabel')}</label>
                <textarea
                  rows={2}
                  value={preOp}
                  onChange={(e) => setPreOp(e.target.value)}
                  placeholder={ts('preOpPlaceholder')}
                  className="w-full bg-slate-950 border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-white resize-none"
                />
              </div>
            </>
          )}

          <div>
            <label className="block text-[11px] text-slate-400 mb-1">{ts('arrivalDateLabel')}</label>
            <input
              type="date"
              value={arrivalDate}
              onChange={(e) => setArrivalDate(e.target.value)}
              dir="ltr"
              className="w-full bg-slate-950 border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-white"
            />
          </div>
          <div>
            <label className="block text-[11px] text-slate-400 mb-1">{ts('travelNotesLabel')}</label>
            <textarea
              rows={2}
              value={travelNotes}
              onChange={(e) => setTravelNotes(e.target.value)}
              placeholder={ts('travelNotesPlaceholder')}
              className="w-full bg-slate-950 border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-white resize-none"
            />
          </div>
          <div className="flex flex-wrap gap-2 pt-1">
            <button
              type="button"
              disabled={saving}
              onClick={() => void saveUpdate()}
              className="px-3.5 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-500 text-white text-xs font-medium disabled:opacity-50"
            >
              {saving ? '...' : ts('saveBtn')}
            </button>
            {mode === 'patient' && currentTravel === 'READY_TO_TRAVEL' && (
              <button
                type="button"
                disabled={saving}
                onClick={() => void saveUpdate('CONFIRMED_TRAVEL')}
                className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium disabled:opacity-50"
              >
                {ts('confirmTravelBtn')}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
