'use client'

import { useState, useEffect, useCallback } from 'react'
import { useSession } from 'next-auth/react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { useAppLocale } from '@/hooks/useAppLocale'
import DashboardShell from '@/components/dashboard/DashboardShell'

const DAY_KEYS = [
  'SUNDAY',
  'MONDAY',
  'TUESDAY',
  'WEDNESDAY',
  'THURSDAY',
  'FRIDAY',
  'SATURDAY',
] as const

interface SlotItem {
  day: string
  startTime: string
  endTime: string
  slotMinutes: number
  isActive: boolean
}

const DEFAULT_SLOTS: SlotItem[] = DAY_KEYS.map((d) => ({
  day: d,
  startTime: '08:00',
  endTime: '20:00',
  slotMinutes: 30,
  isActive: ['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY'].includes(d),
}))

export default function FacilityAvailabilityPage() {
  const { data: session, status } = useSession()
  const router = useRouter()
  const t = useTranslations()
  const tf = useTranslations('dashboard.facility')
  const { dir } = useAppLocale()
  const backArrow = dir === 'rtl' ? '→' : '←'
  const forwardArrow = dir === 'rtl' ? '←' : '→'
  const tdoc = useTranslations('dashboard.doctor')
  const tdays = useTranslations('dashboard.days')

  const [slots, setSlots] = useState<SlotItem[]>(DEFAULT_SLOTS)
  const [isLoading, setIsLoading] = useState(true)
  const [isSaving, setIsSaving] = useState(false)
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null)

  const fetchAvailability = useCallback(async () => {
    try {
      const res = await fetch('/api/facility/availability')
      const data = await res.json()
      if (Array.isArray(data.data) && data.data.length > 0) {
        setSlots(
          DAY_KEYS.map((d) => {
            const saved = data.data.find((s: SlotItem) => s.day === d)
            return saved
              ? {
                  day: d,
                  startTime: saved.startTime,
                  endTime: saved.endTime,
                  slotMinutes: saved.slotMinutes,
                  isActive: saved.isActive,
                }
              : {
                  day: d,
                  startTime: '08:00',
                  endTime: '20:00',
                  slotMinutes: 30,
                  isActive: false,
                }
          }),
        )
      }
    } catch {
      /* keep defaults */
    } finally {
      setIsLoading(false)
    }
  }, [])

  useEffect(() => {
    if (status === 'unauthenticated') {
      router.push('/login')
      return
    }
    if (session && session.user.role !== 'FACILITY') {
      router.push('/unauthorized')
      return
    }
    if (session) void fetchAvailability()
  }, [session, status, router, fetchAvailability])

  const toggle = (day: string) =>
    setSlots((p) => p.map((s) => (s.day === day ? { ...s, isActive: !s.isActive } : s)))

  const update = (day: string, field: keyof SlotItem, value: string | number) =>
    setSlots((p) => p.map((s) => (s.day === day ? { ...s, [field]: value } : s)))

  async function handleSave() {
    setIsSaving(true)
    setMessage(null)
    try {
      const res = await fetch('/api/facility/availability', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(slots.filter((s) => s.isActive)),
      })
      const data = await res.json()
      if (data.data?.error || !res.ok) {
        setMessage({
          type: 'error',
          text: data.data?.message ?? data.error?.message ?? t('common.error'),
        })
      } else {
        setMessage({ type: 'success', text: tf('availability_saved') })
      }
    } catch {
      setMessage({ type: 'error', text: t('common.error') })
    } finally {
      setIsSaving(false)
      setTimeout(() => setMessage(null), 3500)
    }
  }

  return (
    <DashboardShell>
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-10">
        <div className="flex flex-wrap items-start justify-between gap-4 mb-6">
          <div>
            <Link href="/dashboard/facility/overview" className="text-slate-400 hover:text-white text-sm">
              {backArrow} {tf('overview_title')}
            </Link>
            <h1 className="text-2xl font-bold text-white mt-2">{tf('availability_title')}</h1>
            <p className="text-slate-400 text-sm mt-1">{tf('availability_subtitle')}</p>
          </div>
          <div className="text-sm text-slate-400 pt-6">
            {tdoc('active_days', { count: slots.filter((s) => s.isActive).length })}
          </div>
        </div>

        {isLoading ? (
          <div className="flex justify-center py-20">
            <div className="animate-spin w-8 h-8 border-2 border-teal-500 border-t-transparent rounded-full" />
          </div>
        ) : (
          <>
            <div className="space-y-3 mb-6">
              {DAY_KEYS.map((d) => {
                const slot = slots.find((s) => s.day === d)!
                return (
                  <div
                    key={d}
                    className={`bg-white/[0.03] border rounded-2xl p-4 transition-all ${
                      slot.isActive ? 'border-teal-500/25' : 'border-white/[0.06] opacity-60'
                    }`}
                  >
                    <div className="flex flex-wrap items-center gap-4">
                      <button
                        type="button"
                        onClick={() => toggle(d)}
                        className={`w-12 h-6 rounded-full relative transition-all flex-shrink-0 ${
                          slot.isActive ? 'bg-teal-500' : 'bg-white/10'
                        }`}
                      >
                        <div
                          className={`w-4 h-4 bg-white rounded-full absolute top-1 transition-all ${
                            slot.isActive ? 'right-1' : 'left-1'
                          }`}
                        />
                      </button>

                      <span className="text-white font-medium w-24 text-sm">{tdays(d)}</span>

                      {slot.isActive && (
                        <div className="flex flex-wrap items-center gap-3 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="text-slate-400 text-xs">{tdoc('from')}</span>
                            <input
                              type="time"
                              value={slot.startTime}
                              onChange={(e) => update(d, 'startTime', e.target.value)}
                              className="bg-white/5 border border-white/10 rounded-lg px-2.5 py-1.5 text-white text-xs focus:outline-none focus:border-teal-500/50"
                              dir="ltr"
                            />
                          </div>
                          <div className="flex items-center gap-1.5">
                            <span className="text-slate-400 text-xs">{tdoc('to')}</span>
                            <input
                              type="time"
                              value={slot.endTime}
                              onChange={(e) => update(d, 'endTime', e.target.value)}
                              className="bg-white/5 border border-white/10 rounded-lg px-2.5 py-1.5 text-white text-xs focus:outline-none focus:border-teal-500/50"
                              dir="ltr"
                            />
                          </div>
                          <select
                            value={slot.slotMinutes}
                            onChange={(e) => update(d, 'slotMinutes', Number(e.target.value))}
                            className="bg-white/5 border border-white/10 rounded-lg px-2.5 py-1.5 text-white text-xs focus:outline-none"
                          >
                            {[15, 20, 30, 45, 60].map((m) => (
                              <option key={m} value={m} className="bg-slate-900">
                                {m} {tdoc('min_short')}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>

            {message && (
              <div
                className={`mb-4 px-4 py-3 rounded-xl text-sm border ${
                  message.type === 'success'
                    ? 'bg-emerald-500/10 border-emerald-500/20 text-emerald-400'
                    : 'bg-red-500/10 border-red-500/20 text-red-400'
                }`}
              >
                {message.text}
              </div>
            )}

            <button
              type="button"
              onClick={() => void handleSave()}
              disabled={isSaving}
              className="w-full py-3.5 bg-gradient-to-r from-teal-500 to-emerald-600 hover:from-teal-400 hover:to-emerald-500 disabled:opacity-50 text-white font-semibold rounded-xl transition-all"
            >
              {isSaving ? t('common.loading') : tf('save_availability')}
            </button>
          </>
        )}
      </div>
    </DashboardShell>
  )
}
