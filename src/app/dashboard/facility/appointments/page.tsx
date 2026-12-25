'use client'

import { useState, useEffect } from 'react'
import { useSession } from 'next-auth/react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { useAppointments, type Appointment } from '@/hooks/useAppointments'
import DashboardShell from '@/components/dashboard/DashboardShell'
import { useAppLocale } from '@/hooks/useAppLocale'
import { DashboardIcon } from '@/components/dashboard/DashboardIcon'
import SurgeryTravelPanel, { AppointmentPurposeBadge } from '@/components/appointments/SurgeryTravelPanel'
import ScheduleSurgeryModal from '@/components/appointments/ScheduleSurgeryModal'
import { CrossBorderTimeHint } from '@/components/appointments/CrossBorderTimeHint'

interface FacilityDoctor {
  doctorId: string
  doctor: { firstName: string; lastName: string }
}

const STATUS_COLORS: Record<string, string> = {
  PENDING: 'bg-amber-500/10 text-amber-400 border-amber-500/20',
  CONFIRMED: 'bg-blue-500/10 text-blue-400 border-blue-500/20',
  COMPLETED: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20',
  CANCELLED: 'bg-red-500/10 text-red-400 border-red-500/20',
  NO_SHOW: 'bg-slate-500/10 text-slate-400 border-slate-500/20',
}

const FILTERS = ['all', 'PENDING', 'CONFIRMED', 'COMPLETED', 'CANCELLED', 'NO_SHOW'] as const

export default function FacilityAppointmentsPage() {
  const { data: session, status } = useSession()
  const router = useRouter()
  const tf = useTranslations('dashboard.facility')
  const ta = useTranslations('appointment')
  const td = useTranslations('dashboard')
  const tx = useTranslations('dashboardExtra')
  const ts = useTranslations('appointment.surgery')
  const trf = useTranslations('appointmentRefund')
  const { dir, dateLocale } = useAppLocale()
  const backArrow = dir === 'rtl' ? '→' : '←'
  const [refundToast, setRefundToast] = useState('')

  const [activeFilter, setActiveFilter] = useState<string>('all')
  const [purposeFilter, setPurposeFilter] = useState<'all' | 'SURGERY'>('all')
  const [surgeryModal, setSurgeryModal] = useState<{ clientUserId: string; patientLabel?: string; doctorId?: string } | null>(null)
  const [doctorFilter, setDoctorFilter] = useState('')
  const [fromDate, setFromDate] = useState('')
  const [toDate, setToDate] = useState('')
  const [doctors, setDoctors] = useState<FacilityDoctor[]>([])
  const [modalAction, setModalAction] = useState<{
    type: 'complete' | 'cancel'
    appointmentId: string
  } | null>(null)
  const [modalText, setModalText] = useState('')
  const [submittingModal, setSubmittingModal] = useState(false)

  const {
    appointments,
    total,
    isLoading,
    confirmAppointment,
    completeAppointment,
    cancelAppointment,
    noShowAppointment,
    refetch,
    lastRefund,
  } = useAppointments({
    limit: 50,
    ...(activeFilter !== 'all' ? { status: activeFilter } : {}),
    ...(purposeFilter === 'SURGERY' ? { purpose: 'SURGERY' } : {}),
    ...(doctorFilter ? { doctorId: doctorFilter } : {}),
    ...(fromDate ? { fromDate } : {}),
    ...(toDate ? { toDate } : {}),
  })

  useEffect(() => {
    if (status === 'unauthenticated') {
      router.push('/login')
      return
    }
    if (session && session.user.role !== 'FACILITY') {
      router.push('/unauthorized')
      return
    }
    fetch('/api/facility/doctors')
      .then((r) => r.json())
      .then((d) => setDoctors(d.data ?? []))
      .catch(() => {})
  }, [session, status, router])

  useEffect(() => {
    if (!lastRefund?.mode) return
    const key = lastRefund.mode as
      | 'wallet_completed'
      | 'wallet_pending'
      | 'internal_credit'
      | 'preview_no_transaction'
      | 'already_refunded'
      | 'no_payment'
      | 'failed'
    setRefundToast(trf(key, { amount: lastRefund.amount ?? 0 }))
    const timer = window.setTimeout(() => setRefundToast(''), 8000)
    return () => window.clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastRefund])

  const pending = appointments.filter((a) => a.status === 'PENDING')
  const upcoming = appointments.filter((a) => a.status === 'CONFIRMED')

  const filterLabel = (key: string) =>
    key === 'all' ? tf('appointments_filter_all') : ta(`status.${key}` as 'status.PENDING')

  async function submitModal() {
    if (!modalAction) return
    setSubmittingModal(true)
    try {
      if (modalAction.type === 'complete') {
        await completeAppointment(modalAction.appointmentId, modalText.trim() || undefined)
      } else {
        await cancelAppointment(
          modalAction.appointmentId,
          modalText.trim() || tf('appointments_cancel_default'),
        )
      }
      setModalAction(null)
      setModalText('')
    } finally {
      setSubmittingModal(false)
    }
  }

  return (
    <DashboardShell>
      <div className="max-w-4xl mx-auto px-4 sm:px-6 py-10">
        <div className="flex flex-wrap items-start justify-between gap-4 mb-8">
          <div>
            <Link href="/dashboard/facility/overview" className="text-slate-400 hover:text-white text-sm">
              {backArrow} {tf('overview_title')}
            </Link>
            <h1 className="text-2xl font-bold text-white mt-2">{tf('appointments_title')}</h1>
            <p className="text-slate-400 text-sm mt-1">{tf('appointments_subtitle', { count: total })}</p>
          </div>
        </div>

        {refundToast && (
          <div className="mb-5 rounded-xl px-4 py-3 text-sm bg-emerald-500/10 border border-emerald-500/25 text-emerald-200">
            {refundToast}
          </div>
        )}

        <div className="grid grid-cols-3 gap-3 mb-6">
          <div className="bg-amber-500/10 border border-amber-500/20 rounded-xl p-4">
            <p className="text-2xl font-bold text-amber-400">{pending.length}</p>
            <p className="text-slate-400 text-xs mt-1">{ta('status.PENDING')}</p>
          </div>
          <div className="bg-blue-500/10 border border-blue-500/20 rounded-xl p-4">
            <p className="text-2xl font-bold text-blue-400">{upcoming.length}</p>
            <p className="text-slate-400 text-xs mt-1">{ta('status.CONFIRMED')}</p>
          </div>
          <div className="bg-emerald-500/10 border border-emerald-500/20 rounded-xl p-4">
            <p className="text-2xl font-bold text-emerald-400">
              {appointments.filter((a) => a.status === 'COMPLETED').length}
            </p>
            <p className="text-slate-400 text-xs mt-1">{ta('status.COMPLETED')}</p>
          </div>
        </div>

        <div className="flex flex-wrap gap-3 mb-4">
          <select
            value={doctorFilter}
            onChange={(e) => setDoctorFilter(e.target.value)}
            className="bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-white text-sm"
          >
            <option value="" className="bg-slate-900">
              {tf('appointments_all_doctors')}
            </option>
            {doctors.map((d) => (
              <option key={d.doctorId} value={d.doctorId} className="bg-slate-900">
                {tx('doctorPrefix')} {d.doctor.firstName} {d.doctor.lastName}
              </option>
            ))}
          </select>

          <input
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            aria-label={tf('appointments_from_date')}
            className="bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-white text-sm"
            dir="ltr"
          />
          <input
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            aria-label={tf('appointments_to_date')}
            className="bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-white text-sm"
            dir="ltr"
          />

          {(doctorFilter || fromDate || toDate || activeFilter !== 'all') && (
            <button
              type="button"
              onClick={() => {
                setDoctorFilter('')
                setFromDate('')
                setToDate('')
                setActiveFilter('all')
              }}
              className="px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 text-xs"
            >
              {tf('appointments_reset_filters')}
            </button>
          )}
        </div>

        <div className="flex flex-wrap gap-2 mb-6">
          <button
            type="button"
            onClick={() => setPurposeFilter((v) => (v === 'SURGERY' ? 'all' : 'SURGERY'))}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium border transition-all ${
              purposeFilter === 'SURGERY'
                ? 'border-rose-500/40 bg-rose-500/15 text-rose-300'
                : 'border-white/10 bg-white/[0.03] text-slate-400 hover:text-white'
            }`}
          >
            <DashboardIcon name="plane" className="w-3.5 h-3.5" />
            {ts('filterSurgery')}
          </button>
          {FILTERS.map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => setActiveFilter(key)}
              className={`px-3 py-1.5 rounded-xl text-xs font-medium border transition-all ${
                activeFilter === key
                  ? 'border-teal-500/40 bg-teal-500/15 text-teal-300'
                  : 'border-white/10 bg-white/[0.03] text-slate-400 hover:text-white'
              }`}
            >
              {filterLabel(key)}
            </button>
          ))}
        </div>

        {modalAction && (
          <div className="mb-6 rounded-2xl p-5 bg-white/[0.04] border border-teal-500/30 space-y-3">
            <p className="text-white font-semibold text-sm">
              {modalAction.type === 'complete'
                ? tf('appointments_notes_prompt')
                : tf('appointments_cancel_reason')}
            </p>
            <textarea
              value={modalText}
              onChange={(e) => setModalText(e.target.value)}
              rows={2}
              className="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-white text-sm resize-none"
            />
            <div className="flex gap-2">
              <button
                type="button"
                disabled={submittingModal}
                onClick={() => void submitModal()}
                className="px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-medium disabled:opacity-50"
              >
                {submittingModal ? '...' : tf('save_btn')}
              </button>
              <button
                type="button"
                onClick={() => {
                  setModalAction(null)
                  setModalText('')
                }}
                className="px-4 py-2 rounded-xl bg-white/5 text-slate-300 text-xs"
              >
                {tf('close_panel')}
              </button>
            </div>
          </div>
        )}

        {isLoading ? (
          <div className="flex justify-center py-16">
            <div className="animate-spin w-8 h-8 border-2 border-teal-500 border-t-transparent rounded-full" />
          </div>
        ) : appointments.length === 0 ? (
          <div className="text-center py-16 bg-white/[0.03] border border-white/[0.08] rounded-2xl">
            <div className="mb-3 flex justify-center text-slate-400"><DashboardIcon name="calendar" className="w-10 h-10" /></div>
            <p className="text-slate-400">{tf('appointments_empty')}</p>
          </div>
        ) : (
          <div className="space-y-3">
            {appointments.map((apt) => (
              <FacilityAppointmentCard
                key={apt.id}
                apt={apt}
                dateLocale={dateLocale}
                tf={tf}
                ta={ta}
                td={td}
                scheduleLabel={ts('scheduleSurgeryBtn')}
                onRefresh={() => void refetch()}
                onScheduleSurgery={
                  apt.clientId && apt.purpose !== 'SURGERY' && ['CONFIRMED', 'COMPLETED'].includes(apt.status)
                    ? () =>
                        setSurgeryModal({
                          clientUserId: apt.clientId as string,
                          patientLabel: apt.clientName ?? undefined,
                          doctorId: apt.doctorId ?? undefined,
                        })
                    : undefined
                }
                onConfirm={apt.status === 'PENDING' ? () => void confirmAppointment(apt.id) : undefined}
                onComplete={
                  apt.status === 'CONFIRMED'
                    ? () => {
                        setModalText('')
                        setModalAction({ type: 'complete', appointmentId: apt.id })
                      }
                    : undefined
                }
                onNoShow={apt.status === 'CONFIRMED' ? () => void noShowAppointment(apt.id) : undefined}
                onCancel={
                  ['PENDING', 'CONFIRMED'].includes(apt.status)
                    ? () => {
                        setModalText('')
                        setModalAction({ type: 'cancel', appointmentId: apt.id })
                      }
                    : undefined
                }
              />
            ))}
          </div>
        )}

        {!isLoading && appointments.length > 0 && (
          <button
            type="button"
            onClick={() => void refetch()}
            className="mt-6 text-slate-400 hover:text-white text-sm"
          >
            {tf('appointments_refresh')}
          </button>
        )}
      </div>
      {surgeryModal && (
        <ScheduleSurgeryModal
          open={!!surgeryModal}
          clientUserId={surgeryModal.clientUserId}
          patientLabel={surgeryModal.patientLabel}
          defaultDoctorId={surgeryModal.doctorId}
          onClose={() => setSurgeryModal(null)}
          onScheduled={() => void refetch()}
        />
      )}
    </DashboardShell>
  )
}

function FacilityAppointmentCard({
  apt,
  dateLocale,
  tf,
  ta,
  td,
  scheduleLabel,
  onRefresh,
  onScheduleSurgery,
  onConfirm,
  onComplete,
  onNoShow,
  onCancel,
}: {
  apt: Appointment
  dateLocale: string
  tf: (key: string, values?: Record<string, string | number>) => string
  ta: (key: string) => string
  td: (key: string, values?: Record<string, string | number>) => string
  scheduleLabel: string
  onRefresh: () => void
  onScheduleSurgery?: () => void
  onConfirm?: () => void
  onComplete?: () => void
  onNoShow?: () => void
  onCancel?: () => void
}) {
  const date = new Date(apt.scheduledAt)
  return (
    <div className="bg-white/[0.03] border border-white/[0.08] rounded-2xl p-5">
      <div className="flex items-start justify-between gap-4">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 mb-2 flex-wrap">
            <span className={`px-2.5 py-1 text-xs font-medium rounded-full border ${STATUS_COLORS[apt.status]}`}>
              {ta(`status.${apt.status}` as 'status.PENDING')}
            </span>
            <AppointmentPurposeBadge purpose={apt.purpose} />
            <span className="text-xs text-slate-500">
              <span className="inline-flex items-center gap-1"><DashboardIcon name={apt.type === 'ONLINE' ? 'laptop' : 'hospital'} className="w-3.5 h-3.5" /> {apt.type === 'ONLINE' ? ta('online') : ta('in_person')}</span>
            </span>
          </div>

          {apt.doctor && <p className="text-white font-semibold text-sm">{apt.doctor}</p>}
          {apt.doctorDetails?.specialization && (
            <p className="text-emerald-400 text-xs mb-1">{apt.doctorDetails.specialization}</p>
          )}
          {!apt.doctor && apt.facility && (
            <p className="text-white font-semibold text-sm">{apt.facility}</p>
          )}

          {apt.clientName && (
            <p className="text-slate-400 text-xs mt-1">
              {tf('appointments_client')}: {apt.clientName}
            </p>
          )}

          <p className="text-slate-300 text-sm mt-2">
            {date.toLocaleDateString(dateLocale, {
              weekday: 'long',
              year: 'numeric',
              month: 'long',
              day: 'numeric',
            })}
          </p>
          <p className="text-slate-400 text-xs mt-0.5">
            {date.toLocaleTimeString(dateLocale, { hour: '2-digit', minute: '2-digit' })} · {apt.duration}{' '}
            {td('minutes')}
          </p>
          <CrossBorderTimeHint
            scheduledAt={apt.scheduledAt}
            locale={dateLocale}
            targetCountry={apt.clientCountry}
            mode="patient"
          />

          {apt.reason && (
            <p className="text-slate-500 text-xs mt-1">
              {td('reason_label')}: {apt.reason}
            </p>
          )}
          {apt.doctorNotes && (
            <p className="text-teal-300/80 text-xs mt-1 inline-flex items-center gap-1"><DashboardIcon name="edit" className="w-3.5 h-3.5 shrink-0" /> {apt.doctorNotes}</p>
          )}
          {apt.cancelReason && (
            <p className="text-red-400/70 text-xs mt-1">
              {td('cancel_reason_label')}: {apt.cancelReason}
            </p>
          )}
          {apt.fee != null && (
            <p className="text-teal-400 text-xs mt-1">
              {td('fee_label')}: {apt.fee} π · {apt.isPaid ? td('paid') : td('unpaid')}
            </p>
          )}
          <SurgeryTravelPanel apt={apt} mode="provider" dateLocale={dateLocale} onUpdated={onRefresh} />
        </div>

        <div className="flex flex-col gap-2 flex-shrink-0">
          {onScheduleSurgery && (
            <button
              type="button"
              onClick={onScheduleSurgery}
              className="inline-flex items-center justify-center gap-1 px-3 py-1.5 bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-300 rounded-lg text-xs"
            >
              <DashboardIcon name="plane" className="w-3.5 h-3.5" />
              {scheduleLabel}
            </button>
          )}
          {onConfirm && (
            <button
              type="button"
              onClick={onConfirm}
              className="px-3 py-1.5 bg-blue-500/10 hover:bg-blue-500/20 border border-blue-500/20 text-blue-400 rounded-lg text-xs"
            >
              {tf('appointments_confirm')}
            </button>
          )}
          {onComplete && (
            <button
              type="button"
              onClick={onComplete}
              className="px-3 py-1.5 bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/20 text-emerald-400 rounded-lg text-xs"
            >
              {tf('appointments_complete')}
            </button>
          )}
          {onNoShow && (
            <button
              type="button"
              onClick={onNoShow}
              className="px-3 py-1.5 bg-slate-500/10 hover:bg-slate-500/20 border border-slate-500/20 text-slate-400 rounded-lg text-xs"
            >
              {tf('appointments_no_show')}
            </button>
          )}
          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="px-3 py-1.5 bg-red-500/10 hover:bg-red-500/20 border border-red-500/20 text-red-400 rounded-lg text-xs"
            >
              {ta('cancel')}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
