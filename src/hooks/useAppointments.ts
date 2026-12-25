'use client'
// src/hooks/useAppointments.ts
import { useState, useEffect, useCallback } from 'react'

export interface Appointment {
  id:          string
  status:      string
  type:               string
  purpose?:           'CONSULTATION' | 'SURGERY' | 'FOLLOW_UP' | 'DIAGNOSTIC' | string
  procedureName?:     string | null
  providerCountry?:   string | null
  clientCountry?:     string | null
  surgeryCountry?:    string | null
  surgeryCity?:       string | null
  hospitalDepartment?: string | null
  preOpRequirements?: string | null
  estimatedStayDays?: number | null
  travelStatus?:      'NOT_REQUIRED' | 'PENDING_PREP' | 'READY_TO_TRAVEL' | 'CONFIRMED_TRAVEL' | 'ARRIVED' | string
  travelArrivalDate?: string | null
  travelConfirmedAt?: string | null
  travelNotes?:       string | null
  scheduledAt:        string
  duration:    number
  reason?:     string
  notes?:      string
  doctorNotes?: string
  cancelReason?: string
  fee?:        number
  isPaid:      boolean
  isDepositPaid?: boolean
  depositAmount?: number | null
  paymentPolicy?: 'PAY_BEFORE_BOOKING' | 'DEPOSIT_AND_PAY_LATER' | 'PAY_ON_SERVICE'
  depositPercentage?: number
  doctorId?:   string
  facilityId?: string
  clientId?:   string
  doctor?:     string
  doctorDetails?: { id: string; specialization?: string; avatarUrl?: string }
  facility?:   string
  clientName?: string
  refundStatus?: 'COMPLETED' | 'PENDING' | null
  refundAmount?: number | null
  refundFailureReason?: string | null
  hasReview?:  boolean
  reviewRating?: number
  medicalRecordId?: string | null
  medicalRecordType?: string | null
  canJoinVideo?: boolean
  videoJoinPath?: string | null
}

export function useAppointments(options: {
  status?:   string
  purpose?:  string
  doctorId?: string
  fromDate?: string
  toDate?:   string
  page?:     number
  limit?:    number
  as?:       'patient' | 'provider'
} = {}) {
  const [appointments, setAppointments] = useState<Appointment[]>([])
  const [total,        setTotal]        = useState(0)
  const [isLoading,    setIsLoading]    = useState(true)
  const [error,        setError]        = useState<string | null>(null)
  const [lastRefund,   setLastRefund]   = useState<{ mode?: string; amount?: number } | null>(null)

  const fetchAppointments = useCallback(async () => {
    setIsLoading(true)
    setError(null)
    try {
      const params = new URLSearchParams()
      if (options.status)   params.set('status',   options.status)
      if (options.purpose)  params.set('purpose',  options.purpose)
      if (options.doctorId) params.set('doctorId', options.doctorId)
      if (options.fromDate) params.set('fromDate',  options.fromDate)
      if (options.toDate)   params.set('toDate',    options.toDate)
      if (options.page)     params.set('page',      String(options.page))
      if (options.limit)    params.set('limit',     String(options.limit))
      if (options.as)       params.set('as',        options.as)

      const res  = await fetch(`/api/appointments?${params}`)
      const data = await res.json()
      if (!res.ok) { setError(data.error?.message ?? 'خطأ'); return }
      setAppointments(data.data ?? [])
      setTotal(data.meta?.total ?? 0)
    } catch {
      setError('خطأ في الاتصال')
    } finally {
      setIsLoading(false)
    }
  }, [options.status, options.purpose, options.doctorId, options.fromDate, options.toDate, options.page, options.limit, options.as])

  useEffect(() => { fetchAppointments() }, [fetchAppointments])

  const updateStatus = useCallback(async (
    id: string, status: string, meta?: Record<string, string>
  ): Promise<boolean> => {
    try {
      const res = await fetch(`/api/appointments/${id}/status`, {
        method:  'PUT',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({ status, ...meta }),
      })
      const data = await res.json().catch(() => null)
      if (res.ok) {
        if (data?.data?.refund) setLastRefund(data.data.refund)
        fetchAppointments(); return true
      }
      return false
    } catch { return false }
  }, [fetchAppointments])

  return {
    appointments, total, isLoading, error, lastRefund,
    refetch:             fetchAppointments,
    cancelAppointment:   (id: string, reason: string) => updateStatus(id, 'CANCELLED', { cancelReason: reason }),
    confirmAppointment:  (id: string) => updateStatus(id, 'CONFIRMED'),
    completeAppointment: (id: string, doctorNotes?: string) =>
      updateStatus(id, 'COMPLETED', doctorNotes ? { doctorNotes } : undefined),
    noShowAppointment:   (id: string) => updateStatus(id, 'NO_SHOW'),
  }
}
