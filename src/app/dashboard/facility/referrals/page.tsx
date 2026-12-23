'use client'

import { useState, useEffect, useCallback } from 'react'
import { useTranslations } from 'next-intl'
import { Role } from '@prisma/client'
import DashboardShell from '@/components/dashboard/DashboardShell'
import { DashboardIcon } from '@/components/dashboard/DashboardIcon'
import { useRequireAuth } from '@/hooks/useRequireAuth'
import { useAppLocale } from '@/hooks/useAppLocale'

interface ReferralItem {
  id: string
  status: string
  receiverConsentStatus?: string
  isPaidReferral?: boolean
  reason: string
  notes?: string | null
  resultNotes?: string | null
  clientName: string
  fromDoctor: { id: string; name: string; specialization: string }
  createdAt: string
}

const STATUS_COLORS: Record<string, string> = {
  PENDING: 'bg-amber-500/10 text-amber-400 border-amber-500/20',
  ACCEPTED: 'bg-blue-500/10 text-blue-400 border-blue-500/20',
  COMPLETED: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20',
  CANCELLED: 'bg-red-500/10 text-red-400 border-red-500/20',
}

export default function FacilityReferralsPage() {
  const { isLoading, isAuthenticated } = useRequireAuth({ roles: [Role.FACILITY] })
  const tr = useTranslations('dashboard.referrals')
  const tf = useTranslations('dashboard.facility')
  const tc = useTranslations('common')
  const { dateLocale } = useAppLocale()

  const [referrals, setReferrals] = useState<ReferralItem[]>([])
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState('')

  const fetchReferrals = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch('/api/referrals', { cache: 'no-store' })
      const data = await res.json()
      if (res.ok && Array.isArray(data.data)) setReferrals(data.data)
    } catch {
      setErr(tc('error'))
    } finally {
      setLoading(false)
    }
  }, [tc])

  useEffect(() => {
    if (isAuthenticated) void fetchReferrals()
  }, [isAuthenticated, fetchReferrals])

  async function updateStatus(id: string, status: 'ACCEPTED' | 'COMPLETED' | 'CANCELLED') {
    setErr('')
    const res = await fetch(`/api/referrals/${id}/status`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status }),
    })
    const data = await res.json()
    if (!res.ok || data.success === false) {
      setErr(data.error?.message ?? tc('error'))
      return
    }
    void fetchReferrals()
  }

  async function decideReceiverConsent(id: string, decision: 'APPROVED' | 'REJECTED') {
    setErr('')
    const res = await fetch(`/api/referrals/${id}/receiver-consent`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ decision }),
    })
    const data = await res.json()
    if (!res.ok || data.success === false) {
      setErr(data.error?.message ?? tc('error'))
      return
    }
    void fetchReferrals()
  }

  if (isLoading) {
    return (
      <DashboardShell>
        <div className="flex justify-center py-24">
          <div className="animate-spin w-8 h-8 border-2 border-emerald-500 border-t-transparent rounded-full" />
        </div>
      </DashboardShell>
    )
  }

  return (
    <DashboardShell>
      <div className="max-w-4xl mx-auto px-4 sm:px-6 py-10">
        <div className="mb-6">
          <h1 className="text-2xl font-bold text-white inline-flex items-center gap-2">
            <DashboardIcon name="handshake" className="w-6 h-6 text-indigo-400" />
            {tf('referrals_title')}
          </h1>
          <p className="text-slate-400 text-sm mt-1">{tf('referrals_subtitle')}</p>
        </div>

        {err && (
          <div className="mb-4 px-4 py-3 bg-red-500/10 border border-red-500/20 text-red-400 text-sm rounded-xl">{err}</div>
        )}

        {loading ? (
          <div className="flex justify-center py-16">
            <div className="animate-spin w-8 h-8 border-2 border-indigo-500 border-t-transparent rounded-full" />
          </div>
        ) : referrals.length === 0 ? (
          <div className="text-center py-16 bg-white/[0.03] border border-white/[0.08] rounded-2xl text-slate-400 text-sm">
            {tr('empty')}
          </div>
        ) : (
          <div className="space-y-4">
            {referrals.map((ref) => (
              <div key={ref.id} className="bg-white/[0.03] border border-white/[0.08] rounded-2xl p-5">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-2 flex-wrap">
                      <span className={`px-2.5 py-1 text-xs font-medium rounded-full border ${STATUS_COLORS[ref.status] ?? ''}`}>
                        {tr(`status.${ref.status}` as 'status.PENDING')}
                      </span>
                      <span className="text-xs text-slate-500">
                        {new Date(ref.createdAt).toLocaleDateString(dateLocale)}
                      </span>
                    </div>
                    <p className="text-white text-sm font-medium mb-1">{tr('patient')}: {ref.clientName}</p>
                    <p className="text-slate-400 text-xs mb-2">{tr('from')}: {ref.fromDoctor.name} · {ref.fromDoctor.specialization}</p>
                    <p className="text-slate-300 text-sm">{tr('reason')}: {ref.reason}</p>
                    {ref.notes && <p className="text-slate-500 text-xs mt-1">{tr('notes')}: {ref.notes}</p>}
                  </div>
                  <div className="flex flex-col gap-2 flex-shrink-0">
                    {ref.receiverConsentStatus === 'PENDING' && ref.status === 'PENDING' && (
                      <>
                        <button
                          type="button"
                          onClick={() => void decideReceiverConsent(ref.id, 'APPROVED')}
                          className="px-3 py-1.5 bg-blue-500/20 border border-blue-500/30 text-blue-400 rounded-lg text-xs font-medium"
                        >
                          {tr('accept')}
                        </button>
                        <button
                          type="button"
                          onClick={() => void decideReceiverConsent(ref.id, 'REJECTED')}
                          className="px-3 py-1.5 bg-red-500/10 border border-red-500/20 text-red-400 rounded-lg text-xs"
                        >
                          {tr('reject')}
                        </button>
                      </>
                    )}
                    {ref.status === 'ACCEPTED' && (
                      <button
                        type="button"
                        onClick={() => void updateStatus(ref.id, 'COMPLETED')}
                        className="px-3 py-1.5 bg-emerald-500/20 border border-emerald-500/30 text-emerald-400 rounded-lg text-xs font-medium"
                      >
                        {tr('complete')}
                      </button>
                    )}
                    {ref.status !== 'COMPLETED' && ref.status !== 'CANCELLED' && (
                      <button
                        type="button"
                        onClick={() => void updateStatus(ref.id, 'CANCELLED')}
                        className="px-3 py-1.5 bg-red-500/10 border border-red-500/20 text-red-400 rounded-lg text-xs"
                      >
                        {tr('cancel')}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </DashboardShell>
  )
}
