'use client'
// src/components/appointments/AppointmentForm.tsx
import { useState, useEffect, useCallback, useMemo } from 'react'
import { useSession } from 'next-auth/react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useAppLocale } from '@/hooks/useAppLocale'
import { BookingTimezoneNote } from '@/components/appointments/CrossBorderTimeHint'
import DepositCalculator from '@/components/payments/DepositCalculator'
import PiPaymentConsent from '@/components/payments/PiPaymentConsent'
import { payForAppointment, piPaymentErrorMessage } from '@/lib/pi/pi-payment-client'
import {
  resolveAppointmentPayment,
  type AppointmentPaymentPolicy,
} from '@/lib/payment/appointment-payment'

const ONLINE_ENABLED = process.env.NEXT_PUBLIC_ONLINE_APPOINTMENTS_ENABLED !== 'false'

interface BookableSlot {
  scheduledAt: string
  timeLabel: string
  duration: number
}

export interface BookableAvailability {
  dayOfWeek: string
  startTime: string
  endTime: string
  slotMinutes: number
}

const DAY_ORDER = ['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'] as const

interface AppointmentFormProps {
  availability?: BookableAvailability[]
  doctorId?: string
  facilityId?: string
  doctorUserId?: string
  facilityUserId?: string
  consultationFee?: number | null
  paymentPolicy?: AppointmentPaymentPolicy
  depositPercentage?: number
  onSuccess?: () => void
}

export default function AppointmentForm({
  availability,
  doctorId,
  facilityId,
  doctorUserId,
  facilityUserId,
  consultationFee = null,
  paymentPolicy = 'PAY_ON_SERVICE',
  depositPercentage = 30,
  onSuccess,
}: AppointmentFormProps) {
  const { data: session } = useSession()
  const router = useRouter()
  const t = useTranslations('appointment')
  const tf = useTranslations('appointment.form')
  const tv = useTranslations('appointment.video')
  const ts = useTranslations('appointment.surgery')
  const tDays = useTranslations('dashboard.days')
  const { dateLocale } = useAppLocale()

  const [type, setType] = useState<'IN_PERSON' | 'ONLINE'>('IN_PERSON')
  const [purpose, setPurpose] = useState<'CONSULTATION' | 'FOLLOW_UP' | 'DIAGNOSTIC' | 'SURGERY'>('CONSULTATION')
  const [procedureName, setProcedureName] = useState('')
  const [date, setDate] = useState('')
  const [slots, setSlots] = useState<BookableSlot[]>([])
  const [selectedSlot, setSelectedSlot] = useState<BookableSlot | null>(null)
  const [slotsLoading, setSlotsLoading] = useState(false)
  const [reason, setReason] = useState('')
  const [notes, setNotes] = useState('')
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState(false)
  const [paymentPending, setPaymentPending] = useState(false)
  const [paymentConsent, setPaymentConsent] = useState(false)

  const fee = consultationFee ?? 0

  const paymentQuote = useMemo(
    () =>
      resolveAppointmentPayment({
        fee,
        paymentPolicy,
        depositPercentage,
        isDepositPaid: false,
        isPaid: false,
      }),
    [fee, paymentPolicy, depositPercentage],
  )

  const isSelfTarget =
    !!session?.user?.id &&
    ((!!doctorUserId && session.user.id === doctorUserId) ||
      (!!facilityUserId && session.user.id === facilityUserId))
  const isOwnerPreviewActor =
    Boolean(session?.user?.isOwnerPreview) || session?.user?.role === 'OWNER'
  const isSelfBlocked = isSelfTarget && !isOwnerPreviewActor
  const requiresUpfrontPayment = paymentQuote.requiresPayment && fee > 0 && !!doctorId

  const tomorrow = new Date()
  tomorrow.setDate(tomorrow.getDate() + 1)
  const minDate = tomorrow.toISOString().split('T')[0]

  const hasAvailability = Array.isArray(availability)
  const dutyDays = useMemo(
    () => new Set((availability ?? []).map(a => a.dayOfWeek)),
    [availability],
  )
  const next14Days = useMemo(() => {
    const days: Array<{ value: string; dayOfWeek: string; dayNum: number; onDuty: boolean }> = []
    const base = new Date()
    base.setDate(base.getDate() + 1)
    for (let i = 0; i < 14; i++) {
      const d = new Date(base)
      d.setDate(base.getDate() + i)
      const value = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
      const dayOfWeek = DAY_ORDER[d.getDay()]
      days.push({ value, dayOfWeek, dayNum: d.getDate(), onDuty: dutyDays.has(dayOfWeek) })
    }
    return days
  }, [dutyDays])

  const slotsUrl = doctorId
    ? `/api/doctors/${doctorId}/slots`
    : facilityId
      ? `/api/facilities/${facilityId}/slots`
      : null

  const fetchSlots = useCallback(async (selectedDate: string) => {
    if (!slotsUrl || !selectedDate) return
    setSlotsLoading(true)
    setSelectedSlot(null)
    try {
      const res = await fetch(`${slotsUrl}?date=${selectedDate}`, { cache: 'no-store' })
      const data = await res.json()
      if (!res.ok || data.success === false || data.data?.error) {
        setSlots([])
        setError(data.error?.message ?? data.data?.message ?? tf('slotsUnavailable'))
        return
      }
      setError('')
      setSlots(data.data ?? [])
    } catch {
      setSlots([])
      setError(tf('slotsLoadError'))
    } finally {
      setSlotsLoading(false)
    }
  }, [slotsUrl, tf])

  useEffect(() => {
    if (date) void fetchSlots(date)
    else {
      setSlots([])
      setSelectedSlot(null)
    }
  }, [date, fetchSlots])

  async function handleBook() {
    if (!session) {
      router.push('/login')
      return
    }
    if (isSelfBlocked) {
      setError(tf('selfBookingError'))
      return
    }
    if (!selectedSlot) {
      setError(tf('selectSlotError'))
      return
    }
    if (requiresUpfrontPayment && !paymentConsent) {
      setError(tf('consentRequired'))
      return
    }

    setIsLoading(true)
    setError('')

    try {
      const res = await fetch('/api/appointments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          doctorId,
          facilityId,
          type: purpose === 'SURGERY' ? 'IN_PERSON' : type,
          purpose,
          procedureName: purpose === 'SURGERY' ? (procedureName.trim() || undefined) : undefined,
          scheduledAt: selectedSlot.scheduledAt,
          duration: selectedSlot.duration,
          reason: reason || undefined,
          notes: notes || undefined,
          fee: fee > 0 ? fee : undefined,
        }),
      })

      const data = await res.json()

      if (data.success === false || data.data?.error || !res.ok) {
        if (data.error?.code === 'CLIENT_PROFILE_REQUIRED') {
          // One-tap signup: collect client details now, at booking only.
          router.push(`/onboarding/client?next=${encodeURIComponent(window.location.pathname)}`)
          return
        }
        if (data.error?.code === 'SLOT_TAKEN') {
          // Someone else won this slot; no payment was attempted. Refresh
          // the available times so the patient can pick another one.
          setError(tf('slotTaken'))
          setSelectedSlot(null)
          if (date) void fetchSlots(date)
          return
        }
        setError(
          data.error?.message ??
            data.data?.message ??
            (res.ok ? tf('genericError') : tf('bookingError')),
        )
        return
      }

      const appointmentId = data.data?.id as string | undefined

      if (requiresUpfrontPayment && appointmentId) {
        setPaymentPending(true)
        try {
          await payForAppointment({
            appointmentId,
            fee,
            paymentPolicy,
            depositPercentage,
            isDepositPaid: false,
            isPaid: false,
          })
        } catch (payErr) {
          // Stay on the booking page and keep the full payment error
          // visible; an auto-redirect hid the Pi SDK/server message
          // before it could be read or reported.
          setError(
            tf('paymentCreatedRedirect', { error: piPaymentErrorMessage(payErr) }),
          )
          return
        } finally {
          setPaymentPending(false)
        }
      }

      setSuccess(true)
      onSuccess?.()
      setTimeout(() => router.push('/dashboard/client/appointments'), 1500)
    } catch {
      setError(tf('connectionError'))
    } finally {
      setIsLoading(false)
    }
  }

  async function handleBookWithDemoPayment() {
    if (!session) {
      router.push('/login')
      return
    }
    if (!selectedSlot) {
      setError(tf('selectSlotError'))
      return
    }
    setIsLoading(true)
    setError('')
    try {
      const res = await fetch('/api/appointments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          doctorId,
          facilityId,
          type: purpose === 'SURGERY' ? 'IN_PERSON' : type,
          purpose,
          procedureName: purpose === 'SURGERY' ? (procedureName.trim() || undefined) : undefined,
          scheduledAt: selectedSlot.scheduledAt,
          duration: selectedSlot.duration,
          reason: reason || undefined,
          notes: notes || undefined,
          fee: fee > 0 ? fee : undefined,
        }),
      })
      const data = await res.json()
      if (!res.ok || data.success === false || !data.data?.id) {
        if (data.error?.code === 'CLIENT_PROFILE_REQUIRED') {
          router.push(`/onboarding/client?next=${encodeURIComponent(window.location.pathname)}`)
          return
        }
        setError(data.error?.message ?? tf('bookingError'))
        return
      }
      if (requiresUpfrontPayment) {
        const payRes = await fetch('/api/owner/preview-payment', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            appointmentId: data.data.id,
            paymentType: paymentQuote.paymentType,
          }),
        })
        const payJson = await payRes.json().catch(() => null)
        if (!payRes.ok || payJson?.success === false) {
          setError(payJson?.error?.message ?? tf('bookingError'))
          return
        }
      }
      setSuccess(true)
      onSuccess?.()
      setTimeout(() => router.push('/dashboard/client/appointments'), 1200)
    } catch {
      setError(tf('connectionError'))
    } finally {
      setIsLoading(false)
    }
  }

  if (success) {
    return (
      <div className="text-center py-6">
        <div className="text-4xl mb-2">✅</div>
        <p className="text-emerald-400 font-medium">
          {requiresUpfrontPayment ? tf('bookedAndPaid') : tf('requestSent')}
        </p>
        <p className="text-slate-400 text-sm mt-1">{tf('notificationRedirect')}</p>
      </div>
    )
  }

  const submitLabel = (() => {
    if (isLoading || paymentPending) return paymentPending ? tf('payingWithPi') : tf('booking')
    if (requiresUpfrontPayment) {
      return tf('bookAndPay', { amount: paymentQuote.amount.toFixed(4) })
    }
    return tf('requestBooking')
  })()

  return (
    <div className="space-y-4">
      {error && (
        <div className="bg-red-500/10 border border-red-500/20 rounded-xl px-4 py-3 text-red-400 text-sm break-words whitespace-pre-wrap" role="alert">
          {error}
        </div>
      )}

      {fee > 0 && doctorId && (
        <DepositCalculator
          fee={fee}
          paymentPolicy={paymentPolicy}
          depositPercentage={depositPercentage}
        />
      )}

      {requiresUpfrontPayment && (
        <p className="text-purple-300/90 text-xs bg-purple-500/10 border border-purple-500/20 rounded-xl px-3 py-2">
          {tf('piPaymentNotice', { amount: paymentQuote.amount.toFixed(4) })}
        </p>
      )}

      <div>
        <label className="block text-sm font-medium text-slate-300 mb-1.5">{ts('purposeLabel')}</label>
        <select
          value={purpose}
          onChange={(e) => {
            const next = e.target.value as 'CONSULTATION' | 'FOLLOW_UP' | 'DIAGNOSTIC' | 'SURGERY'
            setPurpose(next)
            if (next === 'SURGERY') setType('IN_PERSON')
          }}
          className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-white text-sm focus:outline-none focus:border-emerald-500/60"
        >
          <option value="CONSULTATION" className="bg-slate-900">{ts('purpose.CONSULTATION')}</option>
          <option value="FOLLOW_UP" className="bg-slate-900">{ts('purpose.FOLLOW_UP')}</option>
          <option value="DIAGNOSTIC" className="bg-slate-900">{ts('purpose.DIAGNOSTIC')}</option>
          <option value="SURGERY" className="bg-slate-900">{ts('purpose.SURGERY')}</option>
        </select>
      </div>

      {purpose === 'SURGERY' && (
        <div className="space-y-2 rounded-xl border border-rose-500/25 bg-rose-500/[0.06] p-3">
          <p className="text-xs text-rose-200">{ts('inPersonOnlyHint')}</p>
          <input
            type="text"
            value={procedureName}
            onChange={(e) => setProcedureName(e.target.value)}
            placeholder={ts('procedurePlaceholder')}
            className="w-full bg-slate-950/60 border border-white/10 rounded-xl px-3 py-2 text-white text-sm placeholder-slate-500 focus:outline-none focus:border-rose-500/50"
          />
        </div>
      )}

      {(() => {
        const typeOptions: Array<'IN_PERSON' | 'ONLINE'> =
          ONLINE_ENABLED && purpose !== 'SURGERY'
            ? ['IN_PERSON', 'ONLINE']
            : ['IN_PERSON']
        return (
      <div className={`grid gap-2 ${ONLINE_ENABLED ? 'grid-cols-2' : 'grid-cols-1'}`}>
        {typeOptions.map(opt => (
          <button
            key={opt}
            type="button"
            onClick={() => setType(opt)}
            className={`py-2.5 rounded-xl border text-sm font-medium transition-all ${
              type === opt
                ? 'border-emerald-500/60 bg-emerald-500/10 text-emerald-400'
                : 'border-white/10 bg-white/5 text-slate-400 hover:border-white/20'
            }`}
          >
            {opt === 'IN_PERSON' ? `🏥 ${t('in_person')}` : `💻 ${t('online')}`}
          </button>
        ))}
      </div>
        )
      })()}

      {type === 'ONLINE' && ONLINE_ENABLED && (
        <p className="text-sky-400/80 text-xs">{tv('booking_hint')}</p>
      )}

      {hasAvailability && (
        <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/[0.06] px-3.5 py-3">
          <p className="text-xs font-semibold text-emerald-300 mb-1.5">🕐 {tf('workingHoursTitle')}</p>
          {availability!.length === 0 ? (
            <p className="text-xs text-slate-400">{tf('noWorkingHours')}</p>
          ) : (
            <ul className="space-y-1">
              {[...availability!]
                .sort((a, b) => DAY_ORDER.indexOf(a.dayOfWeek as typeof DAY_ORDER[number]) - DAY_ORDER.indexOf(b.dayOfWeek as typeof DAY_ORDER[number]))
                .map((a, i) => (
                  <li key={`${a.dayOfWeek}-${a.startTime}-${i}`} className="flex items-center justify-between text-xs text-slate-300">
                    <span>{tDays(a.dayOfWeek as typeof DAY_ORDER[number])}</span>
                    <span dir="ltr" className="font-medium text-slate-200">{a.startTime} - {a.endTime}</span>
                  </li>
                ))}
            </ul>
          )}
        </div>
      )}

      <div>
        <label className="block text-sm font-medium text-slate-300 mb-1.5">{t('date')}</label>
        {hasAvailability ? (
          availability!.length === 0 ? (
            <p className="text-slate-500 text-sm py-2">{tf('noWorkingHours')}</p>
          ) : (
            <>
              <p className="text-xs text-slate-500 mb-2">{tf('chooseAvailableDay')}</p>
              <div className="grid grid-cols-7 gap-1.5" role="group" aria-label={t('date')}>
                {next14Days.map(d => (
                  <button
                    key={d.value}
                    type="button"
                    disabled={!d.onDuty}
                    onClick={() => setDate(d.value)}
                    aria-pressed={date === d.value}
                    title={tDays(d.dayOfWeek as typeof DAY_ORDER[number])}
                    className={`py-2 rounded-lg border text-center transition-all ${
                      !d.onDuty
                        ? 'border-white/5 bg-white/[0.02] text-slate-600 line-through cursor-not-allowed opacity-50'
                        : date === d.value
                          ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-300'
                          : 'border-white/10 bg-white/5 text-slate-300 hover:border-emerald-500/40'
                    }`}
                  >
                    <span className="block text-[10px] leading-tight">{tDays(d.dayOfWeek as typeof DAY_ORDER[number]).slice(0, 3)}</span>
                    <span className="block text-sm font-semibold leading-tight">{d.dayNum}</span>
                  </button>
                ))}
              </div>
            </>
          )
        ) : (
          <input
            type="date"
            value={date}
            min={minDate}
            onChange={e => setDate(e.target.value)}
            className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-white text-sm focus:outline-none focus:border-emerald-500/60 transition-all"
          />
        )}
      </div>

      {date && (
        <div>
          <label className="block text-sm font-medium text-slate-300 mb-1.5">{tf('availableTime')}</label>
          <div className="mb-2">
            <BookingTimezoneNote locale={dateLocale} />
          </div>
          {slotsLoading ? (
            <p className="text-slate-500 text-sm py-2">{tf('loadingSlots')}</p>
          ) : slots.length === 0 ? (
            <p className="text-slate-500 text-sm py-2">{tf('noSlotsToday')}</p>
          ) : (
            <div className="grid grid-cols-3 gap-2 max-h-40 overflow-y-auto">
              {slots.map(slot => (
                <button
                  key={slot.scheduledAt}
                  type="button"
                  onClick={() => setSelectedSlot(slot)}
                  className={`py-2 rounded-lg border text-xs font-medium transition-all ${
                    selectedSlot?.scheduledAt === slot.scheduledAt
                      ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-300'
                      : 'border-white/10 bg-white/5 text-slate-300 hover:border-white/20'
                  }`}
                >
                  {slot.timeLabel}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      <div>
        <label className="block text-sm font-medium text-slate-300 mb-1.5">{t('reason')}</label>
        <input
          type="text"
          value={reason}
          onChange={e => setReason(e.target.value)}
          placeholder={tf('reasonPlaceholder')}
          className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-white text-sm placeholder-slate-500 focus:outline-none focus:border-emerald-500/60 transition-all"
        />
      </div>

      <div>
        <label className="block text-sm font-medium text-slate-300 mb-1.5">{tf('notesOptional')}</label>
        <textarea
          value={notes}
          onChange={e => setNotes(e.target.value)}
          rows={2}
          className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-white text-sm placeholder-slate-500 focus:outline-none focus:border-emerald-500/60 transition-all resize-none"
        />
      </div>

      {requiresUpfrontPayment && (
        <PiPaymentConsent
          checked={paymentConsent}
          onCheckedChange={setPaymentConsent}
          amount={paymentQuote.amount}
          serviceLabel={tf('consentServiceLabel')}
        />
      )}

      {isSelfBlocked && (
        <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/25 text-amber-300 text-xs text-center">
          {tf('selfProfileBanner')}
        </div>
      )}
      {isSelfTarget && isOwnerPreviewActor && (
        <div className="p-3 rounded-xl bg-purple-500/10 border border-purple-400/30 text-purple-200 text-xs text-center">
          {tf('ownerSelfPreviewBanner')}
        </div>
      )}

      <button
        type="button"
        onClick={() => void handleBook()}
        disabled={
          isSelfBlocked ||
          isLoading ||
          paymentPending ||
          !selectedSlot ||
          (requiresUpfrontPayment && !paymentConsent)
        }
        className="w-full bg-gradient-to-r from-pi to-pi-deep hover:from-pi-light hover:to-pi disabled:opacity-50 disabled:cursor-not-allowed text-white font-semibold py-3 rounded-xl transition-all"
      >
        {submitLabel}
      </button>

      {isOwnerPreviewActor && requiresUpfrontPayment && (
        <button
          type="button"
          onClick={() => void handleBookWithDemoPayment()}
          disabled={isLoading || paymentPending || !selectedSlot}
          className="w-full bg-purple-500/20 hover:bg-purple-500/30 border border-purple-400/40 disabled:opacity-50 disabled:cursor-not-allowed text-purple-200 font-semibold py-2.5 rounded-xl text-xs transition-all"
        >
          {tf('ownerDemoBookAndPay', { amount: paymentQuote.amount.toFixed(4) })}
        </button>
      )}

      {!session && (
        <p className="text-center text-slate-500 text-xs">
          {tf('mustLoginBefore')}{' '}
          <a href="/login?site=full" className="text-emerald-400 hover:underline">
            {tf('loginLink')}
          </a>
          {tf('mustLoginAfter') ? ` ${tf('mustLoginAfter')}` : ''}
        </p>
      )}
    </div>
  )
}
