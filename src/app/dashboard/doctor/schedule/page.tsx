'use client'
// src/app/dashboard/doctor/schedule/page.tsx
import { useTranslations } from 'next-intl'
import { useAppointments } from '@/hooks/useAppointments'
import DashboardShell from '@/components/dashboard/DashboardShell'
import VideoJoinButton from '@/components/appointments/VideoJoinButton'
import PatientRecordsModal from '@/components/doctor/PatientRecordsModal'
import SurgeryTravelPanel, { AppointmentPurposeBadge } from '@/components/appointments/SurgeryTravelPanel'
import ScheduleSurgeryModal from '@/components/appointments/ScheduleSurgeryModal'
import { CrossBorderTimeHint } from '@/components/appointments/CrossBorderTimeHint'
import { useAppLocale } from '@/hooks/useAppLocale'
import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import { useSession } from 'next-auth/react'
import { DashboardIcon } from '@/components/dashboard/DashboardIcon'
import { prescriptionHref } from '@/lib/navigation/prescription-paths'

const STATUS_COLORS: Record<string, string> = {
  PENDING:   'bg-amber-500/10 text-amber-400 border-amber-500/20',
  CONFIRMED: 'bg-blue-500/10 text-blue-400 border-blue-500/20',
  COMPLETED: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20',
  CANCELLED: 'bg-red-500/10 text-red-400 border-red-500/20',
}

export default function DoctorSchedulePage() {
  const t = useTranslations()
  const td = useTranslations('dashboard')
  const tdoc = useTranslations('dashboard.doctor')
  const tn = useTranslations('dashboard.nav')
  const tx = useTranslations('doctorScheduleExtra')
  const ts = useTranslations('appointment.surgery')
  const tCase = useTranslations('caseFile')
  const tb = useTranslations('doctorBookings')
  const trf = useTranslations('appointmentRefund')
  const { dateLocale } = useAppLocale()
  const { data: session } = useSession()
  const [purposeFilter, setPurposeFilter] = useState<'all' | 'SURGERY'>('all')
  const { appointments, total, isLoading, confirmAppointment, completeAppointment, cancelAppointment, refetch, lastRefund } = useAppointments(
    purposeFilter === 'SURGERY' ? { purpose: 'SURGERY', limit: 100 } : { limit: 100 },
  )
  const [searchQuery, setSearchQuery] = useState('')
  const [tabFilter, setTabFilter] = useState<'upcoming' | 'past' | 'cancelled' | 'all'>('upcoming')
  const [sortOrder, setSortOrder] = useState<'soonest' | 'latest'>('soonest')
  const [cancelModal, setCancelModal] = useState<{ appointmentId: string; patientLabel?: string; isPaid?: boolean } | null>(null)
  const [cancelReason, setCancelReason] = useState('')
  const [cancelBusy, setCancelBusy] = useState(false)
  const [focusedAppointmentId, setFocusedAppointmentId] = useState<string | null>(null)
  const focusedScrolledRef = useRef(false)
  const [rxToast, setRxToast] = useState('')
  const [recordsModal, setRecordsModal] = useState<{ appointmentId: string; patientLabel?: string } | null>(null)
  const [surgeryModal, setSurgeryModal] = useState<{ clientUserId: string; patientLabel?: string; facilityId?: string } | null>(null)
  const [refundModal, setRefundModal] = useState<{ appointmentId: string; patientLabel?: string } | null>(null)
  const [refundAmount, setRefundAmount] = useState('')
  const [refundReason, setRefundReason] = useState('')
  const [refundBusy, setRefundBusy] = useState(false)
  const [refundErr, setRefundErr] = useState('')
  useEffect(() => {
    if (!lastRefund?.mode) return
    const key = lastRefund.mode as 'wallet_completed'|'wallet_pending'|'internal_credit'|'preview_no_transaction'|'already_refunded'|'no_payment'|'failed'
    setRxToast(trf(key, { amount: lastRefund.amount ?? 0 }))
    const timer = window.setTimeout(() => setRxToast(''), 8000)
    return () => window.clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastRefund])

  async function submitRefund() {
    if (!refundModal || refundReason.trim().length < 5) return
    setRefundBusy(true); setRefundErr('')
    try {
      const res = await fetch(`/api/appointments/${refundModal.appointmentId}/refund`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amount: refundAmount ? Number(refundAmount) : undefined,
          reason: refundReason.trim(),
        }),
      })
      const data = await res.json()
      if (!res.ok || data.success === false) {
        setRefundErr(data.error?.message ?? data.data?.message ?? 'Error')
      } else {
        setRefundModal(null); setRefundAmount(''); setRefundReason('')
        setRxToast(tx('refundDone'))
        void refetch()
        window.setTimeout(() => setRxToast(''), 4000)
      }
    } catch { setRefundErr('Error') } finally { setRefundBusy(false) }
  }

  const profileApproved = session?.user?.approvalStatus === 'APPROVED'
  const [verifState, setVerifState] = useState<string | null>(null)
  const [piBalance, setPiBalance] = useState<number | null>(null)

  useEffect(() => {
    if (profileApproved) {
      setVerifState('APPROVED')
      return
    }
    fetch('/api/doctor/verification-status')
      .then(r => r.json())
      .then(d => setVerifState(d.data?.verificationStatus ?? 'UNVERIFIED'))
      .catch(() => {})
  }, [profileApproved])

  useEffect(() => {
    fetch('/api/doctor/withdrawals')
      .then(r => r.json())
      .then(d => {
        if (d.data?.balance != null) setPiBalance(Number(d.data.balance))
      })
      .catch(() => {})
  }, [])

  // Deep link from dashboard/case/prescription back button:
  // /dashboard/doctor/schedule?appointmentId=<id> lands on that exact booking.
  useEffect(() => {
    const targetId = new URLSearchParams(window.location.search).get('appointmentId')
    if (!targetId) return
    setFocusedAppointmentId(targetId)
    setTabFilter('all')
  }, [])

  useEffect(() => {
    if (!focusedAppointmentId || isLoading || focusedScrolledRef.current) return
    const el = document.getElementById(`appointment-${focusedAppointmentId}`)
    if (el) {
      focusedScrolledRef.current = true
      el.scrollIntoView({ block: 'center' })
    }
  }, [focusedAppointmentId, isLoading, appointments.length])

  if (isLoading) return (
    <div className="min-h-screen bg-slate-950 flex items-center justify-center">
      <div className="animate-spin w-8 h-8 border-2 border-emerald-500 border-t-transparent rounded-full" />
    </div>
  )

  const searched = appointments.filter(a => {
    const q = searchQuery.trim().toLowerCase()
    return !q || (a.clientName ?? '').toLowerCase().includes(q) || (a.reason ?? '').toLowerCase().includes(q)
  })
  const sorted = [...searched].sort((a, b) => sortOrder === 'soonest'
    ? new Date(a.scheduledAt).getTime() - new Date(b.scheduledAt).getTime()
    : new Date(b.scheduledAt).getTime() - new Date(a.scheduledAt).getTime())
  const upcoming  = sorted.filter(a => ['PENDING','CONFIRMED'].includes(a.status))
  const completed = sorted.filter(a => a.status === 'COMPLETED')
  const cancelled = sorted.filter(a => ['CANCELLED','NO_SHOW'].includes(a.status))
  const showUpcoming = tabFilter === 'upcoming' || tabFilter === 'all'
  const showPast = tabFilter === 'past' || tabFilter === 'all'
  const showCancelled = tabFilter === 'cancelled' || tabFilter === 'all'
  const isReviewPending = verifState === 'ADMIN_REVIEW' || verifState === 'PENDING_HUMAN'

  return (
    <DashboardShell>
      {verifState && !['APPROVED'].includes(verifState) && !profileApproved && (
        <div className="max-w-4xl mx-auto px-4 pt-4">
          <Link href="/profile">
            <div className="flex items-center justify-between rounded-xl px-4 py-3 transition-all hover:opacity-90"
              style={{
                background: isReviewPending
                  ? 'rgba(245,158,11,0.1)' : 'rgba(239,68,68,0.1)',
                border: `1px solid ${isReviewPending ? 'rgba(245,158,11,0.3)' : 'rgba(239,68,68,0.3)'}`,
              }}>
              <div className="flex items-center gap-2">
                <span className={isReviewPending ? 'text-amber-400' : 'text-red-400'}><DashboardIcon name={isReviewPending ? 'clock' : 'alert'} className="w-4 h-4" /></span>
                <span className="text-sm font-medium" style={{
                  color: isReviewPending ? '#fbbf24' : '#f87171'
                }}>
                  {isReviewPending ? tdoc('verification_review') : tdoc('verification_unverified')}
                </span>
              </div>
              <span className="text-slate-400 text-xs">{tdoc('verification_cta')}</span>
            </div>
          </Link>
        </div>
      )}
      <div className="max-w-4xl mx-auto px-4 sm:px-6 py-12">
        {rxToast && (
          <div className="mb-4 px-4 py-3 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-emerald-300 text-sm">
            {rxToast}
          </div>
        )}
        <div className="flex items-center justify-between mb-8">
          <div>
            <h1 className="text-2xl font-bold text-white">{tb('title')}</h1>
            <p className="text-slate-400 text-sm mt-1">{tb('subtitle')}</p>
            <p className="text-slate-400 text-sm mt-1">{td('total_appointments', { count: total })}</p>
          </div>
          <div className="flex gap-3 text-sm">
            <div className="px-3 py-1.5 bg-amber-500/10 border border-amber-500/20 rounded-lg text-amber-400">
              {td('upcoming_count', { count: upcoming.length })}
            </div>
            <div className="px-3 py-1.5 bg-emerald-500/10 border border-emerald-500/20 rounded-lg text-emerald-400">
              {td('completed_count', { count: completed.length })}
            </div>
          </div>
        </div>

        {piBalance != null && (
          <div className="mb-6 flex flex-wrap items-center justify-between gap-3 p-4 rounded-2xl bg-purple-500/10 border border-purple-500/25">
            <div>
              <p className="text-slate-400 text-xs">{tx('earningsAfterFee')}</p>
              <p className="text-2xl font-bold text-purple-300" dir="ltr">{piBalance.toFixed(4)} π</p>
            </div>
            <Link
              href="/dashboard/doctor/withdrawals"
              className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-medium"
            >
              <span className="inline-flex items-center gap-1.5"><DashboardIcon name="banknote" className="w-4 h-4" /> {tn('withdrawals')}</span>
            </Link>
          </div>
        )}

        <div className="flex gap-3 mb-6 flex-wrap">
          <Link href="/dashboard/doctor/availability"
            className="px-4 py-2 bg-white/5 hover:bg-white/10 border border-white/10 text-slate-300 rounded-xl text-sm transition-all">
            {tn('availability')}
          </Link>
          <Link href="/dashboard/doctor/payment-settings"
            className="px-4 py-2 bg-white/5 hover:bg-white/10 border border-white/10 text-slate-300 rounded-xl text-sm transition-all">
            {tn('payment_settings')}
          </Link>
          <Link href="/dashboard/doctor/withdrawals"
            className="px-4 py-2 bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/30 text-emerald-300 rounded-xl text-sm transition-all">
            {tn('withdrawals')}
          </Link>
          <Link href="/dashboard/doctor/transactions"
            className="px-4 py-2 bg-white/5 hover:bg-white/10 border border-white/10 text-slate-300 rounded-xl text-sm transition-all">
            {tn('transactions')}
          </Link>
          <Link href="/dashboard/doctor/instant-consult"
            className="px-4 py-2 bg-white/5 hover:bg-white/10 border border-white/10 text-slate-300 rounded-xl text-sm transition-all">
            {tn('instant_consult')}
          </Link>
          <Link href="/dashboard/doctor/analytics"
            className="px-4 py-2 bg-white/5 hover:bg-white/10 border border-white/10 text-slate-300 rounded-xl text-sm transition-all">
            {tn('analytics')}
          </Link>
          <Link href="/dashboard/doctor/publications"
            className="px-4 py-2 bg-white/5 hover:bg-white/10 border border-white/10 text-slate-300 rounded-xl text-sm transition-all">
            {tn('publications')}
          </Link>
          <Link href="/dashboard/doctor/chat"
            className="px-4 py-2 bg-white/5 hover:bg-white/10 border border-white/10 text-slate-300 rounded-xl text-sm transition-all">
            {tn('chat')}
          </Link>
          <Link href="/dashboard/doctor/referrals"
            className="px-4 py-2 bg-white/5 hover:bg-white/10 border border-white/10 text-slate-300 rounded-xl text-sm transition-all">
            {tn('referrals')}
          </Link>
          <Link href="/dashboard/doctor/premio"
            className="px-4 py-2 bg-white/5 hover:bg-white/10 border border-white/10 text-slate-300 rounded-xl text-sm transition-all">
            {tn('premio')}
          </Link>
          <Link href="/profile"
            className="px-4 py-2 bg-white/5 hover:bg-white/10 border border-white/10 text-slate-300 rounded-xl text-sm transition-all">
            {tn('verification')}
          </Link>
        </div>

        <div className="flex flex-wrap gap-2 mb-6">
          <button
            type="button"
            onClick={() => setPurposeFilter('all')}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-medium border transition-all ${
              purposeFilter === 'all'
                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                : 'border-white/10 bg-white/[0.03] text-slate-400 hover:text-white'
            }`}
          >
            {ts('filterAll')}
          </button>
          <button
            type="button"
            onClick={() => setPurposeFilter('SURGERY')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-medium border transition-all ${
              purposeFilter === 'SURGERY'
                ? 'border-rose-500/40 bg-rose-500/15 text-rose-300'
                : 'border-white/10 bg-white/[0.03] text-slate-400 hover:text-white'
            }`}
          >
            <DashboardIcon name="plane" className="w-3.5 h-3.5" />
            {ts('filterSurgery')}
          </button>
        </div>

        <div className="flex flex-col sm:flex-row gap-3 mb-4">
          <input type="search" value={searchQuery} onChange={e => setSearchQuery(e.target.value)} placeholder={tb('searchPlaceholder')}
            className="flex-1 bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-white text-sm" />
          <select value={sortOrder} onChange={e => setSortOrder(e.target.value as 'soonest' | 'latest')}
            className="bg-slate-900 border border-white/10 rounded-xl px-3 py-2.5 text-slate-200 text-sm">
            <option value="soonest">{tb('sortSoonest')}</option>
            <option value="latest">{tb('sortLatest')}</option>
          </select>
        </div>
        <div className="flex flex-wrap gap-2 mb-6">
          {(['upcoming','past','cancelled','all'] as const).map(tab => (
            <button key={tab} type="button" onClick={() => setTabFilter(tab)}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-medium border transition-all ${tabFilter === tab ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300' : 'border-white/10 bg-white/[0.03] text-slate-400 hover:text-white'}`}>
              {tb(`tabs.${tab}`)}
            </button>
          ))}
        </div>

        {showUpcoming && upcoming.length > 0 && (
          <div className="mb-8">
            <h2 className="text-lg font-semibold text-white mb-4">{td('upcoming_section')}</h2>
            <div className="space-y-3">
              {upcoming.map(apt => (
                <div key={apt.id} id={`appointment-${apt.id}`} className={`scroll-mt-24 bg-white/[0.03] border rounded-2xl p-5 ${focusedAppointmentId === apt.id ? 'border-emerald-400/60 ring-1 ring-emerald-400/40' : 'border-white/[0.08]'}`}>
                  <div className="flex items-start justify-between gap-4">
                    <div className="flex-1">
                      <div className="flex items-center gap-2 mb-2">
                        <span className={`px-2.5 py-1 text-xs font-medium rounded-full border ${STATUS_COLORS[apt.status]}`}>
                          {t(`appointment.status.${apt.status}` as 'appointment.status.PENDING')}
                        </span>
                        <AppointmentPurposeBadge purpose={apt.purpose} />
                        <span className="text-xs text-slate-500">
                          <DashboardIcon name={apt.type === 'ONLINE' ? 'laptop' : 'hospital'} className="w-4 h-4 inline-block" />
                        </span>
                      </div>
                      {apt.clientName && (
                        <p className="text-white font-medium text-sm mb-1">
                          {td('patient_label')}: {apt.clientName}
                        </p>
                      )}
                      <p className="text-slate-300 text-sm">
                        {new Date(apt.scheduledAt).toLocaleDateString(dateLocale, {
                          weekday: 'long', year: 'numeric', month: 'long', day: 'numeric'
                        })}
                      </p>
                      <p className="text-slate-400 text-xs mt-0.5">
                        {new Date(apt.scheduledAt).toLocaleTimeString(dateLocale, { hour: '2-digit', minute: '2-digit' })}
                        {' · '}{apt.duration} {td('minutes')}
                      </p>
                      <CrossBorderTimeHint
                        scheduledAt={apt.scheduledAt}
                        locale={dateLocale}
                        targetCountry={apt.clientCountry}
                        mode="patient"
                      />
                      {apt.reason && <p className="text-slate-500 text-xs mt-1">{td('reason_label')}: {apt.reason}</p>}
                      {apt.fee && (
                        <p className="text-emerald-400 text-xs mt-1 inline-flex items-center gap-1">
                          <span>{td('fee_label')}: {apt.fee} {t('common.sar')}</span>
                          <DashboardIcon name={apt.isPaid ? 'check' : 'clock'} className="w-3.5 h-3.5" />
                        </p>
                      )}
                      <SurgeryTravelPanel apt={apt} mode="provider" dateLocale={dateLocale} onUpdated={refetch} />
                    </div>
                    <div className="flex flex-col gap-2">
                      <Link
                        href={`/dashboard/case/${apt.id}`}
                        className="px-3 py-1.5 bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-300 rounded-lg text-xs font-medium transition-all text-center"
                      >
                        {tCase('open')}
                      </Link>
                      <Link href="/dashboard/doctor/chat" className="px-3 py-1.5 bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/30 text-sky-300 rounded-lg text-xs font-medium transition-all text-center">
                        {tb('chatBtn')}
                      </Link>
                      <button type="button" onClick={() => { setCancelModal({ appointmentId: apt.id, patientLabel: apt.clientName ?? undefined, isPaid: apt.isPaid || apt.isDepositPaid }); setCancelReason('') }}
                        className="px-3 py-1.5 bg-red-500/15 hover:bg-red-500/25 border border-red-500/30 text-red-300 rounded-lg text-xs font-medium transition-all">
                        {tb('cancelBtn')}
                      </button>
                      <VideoJoinButton
                        videoJoinPath={apt.videoJoinPath}
                        canJoinVideo={apt.canJoinVideo}
                        compact
                      />
                      {apt.status === 'PENDING' && (
                        <button onClick={() => confirmAppointment(apt.id)}
                          className="px-3 py-1.5 bg-blue-500/20 border border-blue-500/30 text-blue-400 rounded-lg text-xs font-medium hover:bg-blue-500/30 transition-all">
                          {td('confirm_action')}
                        </button>
                      )}
                      {apt.status === 'CONFIRMED' && (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              setRecordsModal({
                                appointmentId: apt.id,
                                patientLabel: apt.clientName ?? undefined,
                              })
                            }
                            className="px-3 py-1.5 bg-sky-500/20 border border-sky-500/30 text-sky-300 rounded-lg text-xs font-medium hover:bg-sky-500/30 transition-all"
                          >
                            {tx('patientRecordsBtn')}
                          </button>
                          <Link
                      href={prescriptionHref(apt.id, 'schedule')}
                      className="px-3 py-1.5 bg-purple-500/20 border border-purple-500/30 text-purple-300 rounded-lg text-xs font-medium hover:bg-purple-500/30 transition-all text-center"
                    >
                      {apt.medicalRecordId ? tx('editRxBtn') : tx('issueRxBtn')}
                    </Link>
                          {apt.clientId && apt.purpose !== 'SURGERY' && (
                            <button
                              type="button"
                              onClick={() =>
                                setSurgeryModal({
                                  clientUserId: apt.clientId as string,
                                  patientLabel: apt.clientName ?? undefined,
                                  facilityId: apt.facilityId ?? undefined,
                                })
                              }
                              className="inline-flex items-center justify-center gap-1 px-3 py-1.5 bg-rose-500/20 border border-rose-500/30 text-rose-300 rounded-lg text-xs font-medium hover:bg-rose-500/30 transition-all"
                            >
                              <DashboardIcon name="plane" className="w-3.5 h-3.5" />
                              {ts('scheduleSurgeryBtn')}
                            </button>
                          )}
                          <button onClick={() => completeAppointment(apt.id)}
                            className="px-3 py-1.5 bg-emerald-500/20 border border-emerald-500/30 text-emerald-400 rounded-lg text-xs font-medium hover:bg-emerald-500/30 transition-all">
                            {td('complete_action')}
                          </button>
                          {apt.isPaid && (
                            <button type="button" onClick={() => setRefundModal({ appointmentId: apt.id, patientLabel: apt.clientName ?? undefined })}
                              className="px-3 py-1.5 bg-amber-500/15 border border-amber-500/30 text-amber-300 rounded-lg text-xs font-medium hover:bg-amber-500/25 transition-all">
                              {tx('refundBtn')}
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {showPast && completed.length > 0 && (
          <div>
            <h2 className="text-lg font-semibold text-white mb-4">{td('recent_completed')}</h2>
            <div className="space-y-2">
              {completed.map(apt => (
                <div key={apt.id} id={`appointment-${apt.id}`} className={`scroll-mt-24 bg-white/[0.02] border rounded-xl p-4 flex flex-wrap justify-between items-center gap-3 ${focusedAppointmentId === apt.id ? 'border-emerald-400/60 ring-1 ring-emerald-400/40' : 'border-white/5'}`}>
                  <div>
                    {apt.clientName && <p className="text-slate-300 text-sm">{apt.clientName}</p>}
                    <p className="text-slate-500 text-xs mt-0.5">
                      {new Date(apt.scheduledAt).toLocaleDateString(dateLocale)}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setRecordsModal({
                          appointmentId: apt.id,
                          patientLabel: apt.clientName ?? undefined,
                        })
                      }
                      className="px-3 py-1.5 bg-sky-500/20 border border-sky-500/30 text-sky-300 rounded-lg text-xs font-medium hover:bg-sky-500/30 transition-all"
                    >
                      {tx('patientRecordsBtn')}
                    </button>
                    <Link
                      href={prescriptionHref(apt.id, 'schedule')}
                      className="px-3 py-1.5 bg-purple-500/20 border border-purple-500/30 text-purple-300 rounded-lg text-xs font-medium hover:bg-purple-500/30 transition-all text-center"
                    >
                      {apt.medicalRecordId ? tx('editRxBtn') : tx('issueRxBtn')}
                    </Link>
                    {apt.clientId && apt.purpose !== 'SURGERY' && (
                      <button
                        type="button"
                        onClick={() =>
                          setSurgeryModal({
                            clientUserId: apt.clientId as string,
                            patientLabel: apt.clientName ?? undefined,
                            facilityId: apt.facilityId ?? undefined,
                          })
                        }
                        className="inline-flex items-center gap-1 px-3 py-1.5 bg-rose-500/20 border border-rose-500/30 text-rose-300 rounded-lg text-xs font-medium hover:bg-rose-500/30 transition-all"
                      >
                        <DashboardIcon name="plane" className="w-3.5 h-3.5" />
                        {ts('scheduleSurgeryBtn')}
                      </button>
                    )}
                    {apt.isPaid && (
                      <button type="button" onClick={() => setRefundModal({ appointmentId: apt.id, patientLabel: apt.clientName ?? undefined })}
                        className="px-3 py-1.5 bg-amber-500/15 border border-amber-500/30 text-amber-300 rounded-lg text-xs font-medium hover:bg-amber-500/25 transition-all">
                        {tx('refundBtn')}
                      </button>
                    )}
                    <span className="text-xs text-emerald-400 inline-flex items-center gap-1"><DashboardIcon name="check" className="w-3.5 h-3.5" /> {t('appointment.status.COMPLETED')}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {showCancelled && cancelled.length > 0 && (
          <div className="mt-8">
            <h2 className="text-lg font-semibold text-white mb-4">{tb('tabs.cancelled')}</h2>
            <div className="space-y-2">
              {cancelled.map(apt => (
                <div key={apt.id} id={`appointment-${apt.id}`} className={`scroll-mt-24 bg-white/[0.02] border rounded-xl p-4 flex flex-wrap justify-between items-center gap-3 ${focusedAppointmentId === apt.id ? 'border-emerald-400/60 ring-1 ring-emerald-400/40' : 'border-white/5'}`}>
                  <div>
                    <p className="text-slate-300 text-sm">{apt.clientName ?? tb('patientFallback')}</p>
                    <p className="text-slate-500 text-xs mt-0.5">{new Date(apt.scheduledAt).toLocaleString(dateLocale)} · {t(`appointment.status.${apt.status}` as 'appointment.status.CANCELLED')}</p>
                    {apt.cancelReason && <p className="text-slate-500 text-xs mt-0.5">{apt.cancelReason}</p>}
                    {apt.refundStatus && (
                      <div className="mt-1.5 space-y-1">
                        <span
                          className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg text-[11px] font-medium border ${
                            apt.refundStatus === 'COMPLETED'
                              ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-300'
                              : 'bg-amber-500/10 border-amber-500/25 text-amber-300'
                          }`}
                        >
                          <DashboardIcon name={apt.refundStatus === 'COMPLETED' ? 'check' : 'clock'} className="w-3 h-3 shrink-0" />
                          {apt.refundStatus === 'COMPLETED'
                            ? trf('badgeCompleted', { amount: (apt.refundAmount ?? 0).toFixed(4) })
                            : trf('badgePending', { amount: (apt.refundAmount ?? 0).toFixed(4) })}
                        </span>
                        {apt.refundStatus === 'PENDING' && apt.refundFailureReason && (
                          <p className="text-[11px] text-amber-300/80">{apt.refundFailureReason}</p>
                        )}
                      </div>
                    )}
                  </div>
                  <Link href={`/dashboard/case/${apt.id}`} className="px-3 py-1.5 bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 rounded-lg text-xs font-medium">{tCase('open')}</Link>
                </div>
              ))}
            </div>
          </div>
        )}

        {sorted.length === 0 && (
          <div className="text-center py-20">
            <div className="mb-4 flex justify-center text-slate-400"><DashboardIcon name="calendar" className="w-12 h-12" /></div>
            <p className="text-slate-400">{searchQuery ? tb('emptySearch') : t('appointment.no_appointments')}</p>
          </div>
        )}
      </div>
      {cancelModal && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 px-4">
          <div className="bg-slate-900 border border-white/[0.08] rounded-2xl p-6 w-full max-w-md">
            <h3 className="text-white font-bold mb-1">{tb('cancelTitle')}</h3>
            {cancelModal.patientLabel && <p className="text-slate-400 text-sm mb-3">{cancelModal.patientLabel}</p>}
            {cancelModal.isPaid && <p className="text-amber-300 text-xs mb-3">{tb('cancelPaidHint')}</p>}
            <textarea value={cancelReason} onChange={e => setCancelReason(e.target.value)} placeholder={tb('cancelReasonPlaceholder')}
              className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white text-sm resize-none mb-4" rows={3} />
            <div className="flex gap-3">
              <button type="button" disabled={cancelBusy || cancelReason.trim().length < 3}
                onClick={async () => { setCancelBusy(true); const ok = await cancelAppointment(cancelModal.appointmentId, cancelReason.trim()); setCancelBusy(false); if (ok) { setCancelModal(null); setRxToast(tb('cancelDone')); window.setTimeout(() => setRxToast(''), 5000) } }}
                className="flex-1 py-3 bg-red-500 hover:bg-red-400 disabled:opacity-50 text-white font-medium rounded-xl text-sm">
                {tb('cancelConfirm')}
              </button>
              <button type="button" onClick={() => setCancelModal(null)} className="flex-1 py-3 bg-white/5 border border-white/10 text-slate-300 rounded-xl text-sm">
                {t('common.cancel')}
              </button>
            </div>
          </div>
        </div>
      )}
      {refundModal && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 px-4">
          <div className="bg-slate-900 border border-white/[0.08] rounded-2xl p-6 w-full max-w-md">
            <h3 className="text-white font-bold mb-1">{tx('refundTitle')}</h3>
            {refundModal.patientLabel && <p className="text-slate-400 text-sm mb-4">{refundModal.patientLabel}</p>}
            <div className="space-y-4">
              <div>
                <label className="text-slate-300 text-sm mb-2 block">{tx('refundAmount')}</label>
                <input type="number" min="0" step="0.0001" inputMode="decimal" value={refundAmount}
                  onChange={e => setRefundAmount(e.target.value)} placeholder="π"
                  className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white text-sm" />
              </div>
              <div>
                <label className="text-slate-300 text-sm mb-2 block">{tx('refundReason')} *</label>
                <textarea value={refundReason} onChange={e => setRefundReason(e.target.value)} rows={3}
                  className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white text-sm resize-none" />
              </div>
              <p className="text-slate-500 text-xs">{tx('refundHint')}</p>
              {refundErr && <p className="text-red-400 text-sm">{refundErr}</p>}
            </div>
            <div className="flex gap-3 mt-6">
              <button onClick={() => void submitRefund()} disabled={refundBusy || refundReason.trim().length < 5}
                className="flex-1 py-3 bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-white font-medium rounded-xl text-sm">
                {tx('refundSubmit')}
              </button>
              <button onClick={() => setRefundModal(null)}
                className="flex-1 py-3 bg-white/5 border border-white/10 text-slate-300 rounded-xl text-sm">
                {t('common.cancel')}
              </button>
            </div>
          </div>
        </div>
      )}
      <PatientRecordsModal
        open={!!recordsModal}
        appointmentId={recordsModal?.appointmentId}
        patientLabel={recordsModal?.patientLabel}
        onClose={() => setRecordsModal(null)}
      />
      {surgeryModal && (
        <ScheduleSurgeryModal
          open={!!surgeryModal}
          clientUserId={surgeryModal.clientUserId}
          patientLabel={surgeryModal.patientLabel}
          defaultFacilityId={surgeryModal.facilityId}
          onClose={() => setSurgeryModal(null)}
          onScheduled={() => {
            setRxToast(ts('scheduledToast'))
            void refetch()
            window.setTimeout(() => setRxToast(''), 4000)
          }}
        />
      )}
    </DashboardShell>
  )
}
