'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { DashboardIcon } from '@/components/dashboard/DashboardIcon'
import {
  compareAppointmentTimezones,
  DEFAULT_BOOKING_TIMEZONE,
  getBrowserTimezone,
} from '@/lib/appointments/timezone'

export function CrossBorderTimeHint({
  scheduledAt,
  locale,
  targetCountry,
  mode,
}: {
  scheduledAt: string
  locale: string
  targetCountry?: string | null
  mode: 'provider' | 'patient'
}) {
  const t = useTranslations('appointment.timezone')
  const [viewerZone, setViewerZone] = useState<string | null>(null)

  useEffect(() => {
    setViewerZone(getBrowserTimezone())
  }, [])

  if (!viewerZone || !targetCountry) return null

  const cmp = compareAppointmentTimezones({
    scheduledAt,
    locale,
    targetCountry,
    viewerZone,
  })
  if (!cmp || !cmp.isDifferentOffset) return null

  const label = mode === 'provider'
    ? t('providerTime', {
        time: cmp.targetTime,
        country: targetCountry.toUpperCase(),
        offset: cmp.targetOffset,
      })
    : t('patientTime', {
        time: cmp.targetTime,
        country: targetCountry.toUpperCase(),
        offset: cmp.targetOffset,
      })

  return (
    <p className="mt-1 inline-flex flex-wrap items-center gap-1.5 text-[11px] text-sky-300/90">
      <DashboardIcon name="globe" className="w-3.5 h-3.5 shrink-0" />
      <span>{label}</span>
      {cmp.diffLabel && (
        <span className="px-1.5 py-0.5 rounded bg-sky-500/10 border border-sky-500/20 text-[10px]" dir="ltr">
          {cmp.diffLabel}
        </span>
      )}
    </p>
  )
}

export function BookingTimezoneNote({ locale }: { locale: string }) {
  const t = useTranslations('appointment.timezone')
  const [viewerZone, setViewerZone] = useState<string | null>(null)

  useEffect(() => {
    setViewerZone(getBrowserTimezone())
  }, [])

  if (!viewerZone) return null

  const cmp = compareAppointmentTimezones({
    scheduledAt: new Date(),
    locale,
    targetZone: DEFAULT_BOOKING_TIMEZONE,
    viewerZone,
  })
  if (!cmp) return null

  return (
    <p className="text-[11px] text-slate-400 flex items-center gap-1.5">
      <DashboardIcon name="globe" className="w-3.5 h-3.5 shrink-0 text-sky-400" />
      <span>
        {cmp.isDifferentOffset
          ? t('bookingZoneDiff', {
              zone: DEFAULT_BOOKING_TIMEZONE,
              offset: cmp.targetOffset,
              localOffset: cmp.viewerOffset,
              diff: cmp.diffLabel ?? '',
            })
          : t('bookingZoneSame', {
              zone: DEFAULT_BOOKING_TIMEZONE,
              offset: cmp.targetOffset,
            })}
      </span>
    </p>
  )
}
