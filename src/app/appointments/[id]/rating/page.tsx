'use client'

import { useParams, useRouter } from 'next/navigation'
import { useSession } from 'next-auth/react'
import { useEffect, useState, useCallback } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import Navbar from '@/components/common/Navbar'
import ReviewForm from '@/components/reviews/ReviewForm'
import { useAppLocale } from '@/hooks/useAppLocale'

interface AppointmentDetail {
  id: string
  status: string
  doctorId: string | null
  facilityId: string | null
  doctor: string | null
  facility: string | null
  canReview: boolean
  hasReview: boolean
}

export default function AppointmentRatingPage() {
  const { data: session, status } = useSession()
  const { locale, dir } = useAppLocale()
  const t = useTranslations('ratingPage')
  const router = useRouter()
  const params = useParams()
  const appointmentId = params.id as string

  const [appointment, setAppointment] = useState<AppointmentDetail | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState('')

  const loadAppointment = useCallback(async () => {
    try {
      const res = await fetch(`/api/appointments/${appointmentId}`, { cache: 'no-store' })
      const data = await res.json()
      const apt = data.data as AppointmentDetail & { error?: boolean; message?: string }

      if (!res.ok || apt?.error) {
        setError(apt?.message ?? t('appointmentNotFound'))
        return
      }

      setAppointment(apt)

      if (apt.hasReview) {
        setError(t('appointmentAlreadyRated'))
        return
      }
      if (!apt.canReview) {
        setError(t('appointmentOnlyCompleted'))
      }
    } catch {
      setError(t('appointmentLoadError'))
    } finally {
      setIsLoading(false)
    }
  }, [appointmentId, t])

  useEffect(() => {
    if (status === 'unauthenticated') {
      router.push('/login')
      return
    }
    if (!session) return
    void loadAppointment()
  }, [session, status, router, loadAppointment])

  if (isLoading) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center">
        <div className="animate-spin w-8 h-8 border-2 border-emerald-500 border-t-transparent rounded-full" />
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-slate-950" dir={dir}>
      <Navbar locale={locale} />
      <div className="max-w-md mx-auto px-4 sm:px-6 py-12">
        <div className="text-center mb-8">
          <div className="text-4xl mb-3">⭐</div>
          <h1 className="text-2xl font-bold text-white">{t('appointmentTitle')}</h1>
          {(appointment?.doctor || appointment?.facility) && (
            <p className="text-slate-300 text-sm mt-2">{appointment.doctor ?? appointment.facility}</p>
          )}
          <p className="text-slate-400 text-sm mt-1">{t('subtitle')}</p>
        </div>

        <div className="bg-white/[0.03] border border-white/[0.08] rounded-2xl p-6">
          {error ? (
            <div className="text-center py-4">
              <p className="text-amber-400 text-sm">{error}</p>
              <Link
                href="/dashboard/client/appointments"
                className="mt-4 inline-block text-slate-400 hover:text-white text-sm transition-colors"
              >
                {dir === 'rtl' ? `→ ${t('backToAppointments')}` : `← ${t('backToAppointments')}`}
              </Link>
            </div>
          ) : appointment?.canReview && (appointment.doctorId || appointment.facilityId) ? (
            <ReviewForm
              doctorId={appointment.doctorId ?? undefined}
              facilityId={appointment.facilityId ?? undefined}
              appointmentId={appointmentId}
              onSuccess={() => router.push('/dashboard/client/appointments')}
            />
          ) : null}
        </div>
      </div>
    </div>
  )
}
