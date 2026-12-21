'use client'

import { useState, useEffect, useCallback } from 'react'
import { useSession } from 'next-auth/react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import Navbar from '@/components/common/Navbar'
import { useAppLocale } from '@/hooks/useAppLocale'
import { DashboardIcon } from '@/components/dashboard/DashboardIcon'

interface DoctorRow {
  id: string
  fullName: string
  specialization: string
  licenseNumber: string
  licenseExpiryDate?: string | null
  credentialsCount: number
  city?: string | null
  country: string
  email?: string | null
  piUsername?: string | null
  approvalStatus: string
  sessionId?: string | null
  finalScore?: number | null
  riskLevel?: string | null
  createdAt: string
}

const STATUS_BADGE: Record<string, string> = {
  DOCUMENTS_REVIEW: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  APPROVED: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  REJECTED: 'bg-red-500/15 text-red-400 border-red-500/30',
  PENDING: 'bg-slate-500/15 text-slate-300 border-slate-500/30',
}

function expiryBadgeState(iso?: string | null): 'expired' | 'soon' | null {
  if (!iso) return null
  const ms = new Date(iso).getTime() - Date.now()
  if (Number.isNaN(ms)) return null
  if (ms < 0) return 'expired'
  if (ms <= 30 * 24 * 60 * 60 * 1000) return 'soon'
  return null
}

export default function AdminDoctorsPage() {
  const { data: session, status } = useSession()
  const router = useRouter()
  const { locale, dir, dateLocale } = useAppLocale()
  const t = useTranslations('adminPanel.doctors')

  const [doctors, setDoctors] = useState<DoctorRow[]>([])
  const [total, setTotal] = useState(0)
  const [isLoading, setIsLoading] = useState(true)
  const [filter, setFilter] = useState<'PENDING_ALL' | 'DOCUMENTS_REVIEW' | 'APPROVED' | 'REJECTED' | 'ALL'>('PENDING_ALL')
  const [search, setSearch] = useState('')
  const [busyId, setBusyId] = useState<string | null>(null)
  const [rejectId, setRejectId] = useState<string | null>(null)
  const [rejectNotes, setRejectNotes] = useState('')
  const [banner, setBanner] = useState('')

  const loadDoctors = useCallback(async () => {
    setIsLoading(true)
    try {
      const qs = new URLSearchParams({ status: filter, limit: '50' })
      if (search.trim()) qs.set('search', search.trim())
      const res = await fetch(`/api/admin/doctors?${qs.toString()}`, { cache: 'no-store' })
      const data = await res.json()
      setDoctors(Array.isArray(data.data) ? data.data : [])
      setTotal(data.meta?.total ?? 0)
    } catch {
      setDoctors([])
    } finally {
      setIsLoading(false)
    }
  }, [filter, search])

  useEffect(() => {
    if (status === 'unauthenticated') {
      router.push('/login')
      return
    }
    if (session && !['ADMIN', 'OWNER'].includes(session.user.role)) {
      router.push('/unauthorized')
      return
    }
    if (session) void loadDoctors()
  }, [session, status, filter, search, router, loadDoctors])

  async function handleAction(doctorId: string, action: 'approve' | 'reject', notes?: string) {
    setBusyId(doctorId)
    setBanner('')
    try {
      const res = await fetch(`/api/admin/doctors/${doctorId}/approve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, ...(notes ? { notes } : {}) }),
      })
      const json = await res.json()
      if (!res.ok || json.data?.error) {
        setBanner(json.data?.message ?? json.error?.message ?? t('action_error'))
        return
      }
      setRejectId(null)
      setRejectNotes('')
      setBanner(action === 'approve' ? t('approved_msg') : t('rejected_msg'))
      await loadDoctors()
    } catch {
      setBanner(t('action_error'))
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div className="min-h-screen bg-slate-950" dir={dir}>
      <Navbar locale={locale} />
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-10">
        <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
          <div>
            <Link href="/admin" className="text-slate-400 hover:text-white text-sm mb-2 inline-block">
              ← {t('back_to_admin')}
            </Link>
            <h1 className="text-2xl font-bold text-white">{t('title')}</h1>
            <p className="text-slate-400 text-sm mt-1">{t('count_label', { count: total })}</p>
          </div>
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('search_placeholder')}
            className="w-full sm:w-64 bg-white/5 border border-white/10 rounded-xl px-4 py-2 text-white text-sm placeholder-slate-500 focus:outline-none focus:border-emerald-500/50"
          />
        </div>

        <div className="flex flex-wrap gap-2 mb-6">
          {(['PENDING_ALL', 'DOCUMENTS_REVIEW', 'APPROVED', 'REJECTED', 'ALL'] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setFilter(st)}
              className={`px-3.5 py-2 rounded-xl text-xs font-medium border transition-all ${
                filter === st
                  ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300'
                  : 'bg-white/5 border-white/10 text-slate-400 hover:text-white'
              }`}
            >
              {t(`filter_${st.toLowerCase()}`)}
            </button>
          ))}
        </div>

        {banner && (
          <div className="mb-5 px-4 py-3 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-emerald-300 text-sm">
            {banner}
          </div>
        )}

        {isLoading ? (
          <div className="flex justify-center py-20">
            <div className="animate-spin w-8 h-8 border-2 border-emerald-500 border-t-transparent rounded-full" />
          </div>
        ) : doctors.length === 0 ? (
          <div className="text-center py-20 bg-white/[0.03] border border-white/[0.08] rounded-2xl">
            <div className="mb-4 flex justify-center text-emerald-400"><DashboardIcon name="check" className="w-12 h-12" /></div>
            <p className="text-slate-400 text-sm">{t('empty')}</p>
          </div>
        ) : (
          <div className="space-y-4">
            {doctors.map((doctor) => {
              const expState = expiryBadgeState(doctor.licenseExpiryDate)
              const isPending =
                doctor.approvalStatus === 'PENDING' || doctor.approvalStatus === 'DOCUMENTS_REVIEW'
              return (
                <div
                  key={doctor.id}
                  className="bg-white/[0.03] border border-white/[0.08] rounded-2xl p-5 space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div className="flex items-start gap-4 min-w-0 flex-1">
                      <div className="w-12 h-12 rounded-xl bg-emerald-500/10 flex items-center justify-center text-emerald-400 font-bold text-lg flex-shrink-0">
                        {doctor.fullName[0] ?? 'D'}
                      </div>
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-white font-semibold">{doctor.fullName}</h3>
                          <span
                            className={`px-2.5 py-0.5 rounded-full border text-xs font-medium ${STATUS_BADGE[doctor.approvalStatus] ?? STATUS_BADGE.PENDING}`}
                          >
                            {t(`status_${doctor.approvalStatus.toLowerCase()}`)}
                          </span>
                          {expState === 'expired' && (
                            <span className="inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded-full bg-red-500/15 border border-red-500/30 text-red-400">
                              <DashboardIcon name="alert" className="w-3.5 h-3.5" /> {t('license_expired')}
                            </span>
                          )}
                          {expState === 'soon' && (
                            <span className="inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/30 text-amber-300">
                              <DashboardIcon name="clock" className="w-3.5 h-3.5" /> {t('license_expiring_soon')}
                            </span>
                          )}
                          {doctor.finalScore != null && (
                            <span className="text-xs px-2 py-0.5 rounded-full bg-sky-500/15 border border-sky-500/25 text-sky-300 font-mono">
                              AI: {Math.round(doctor.finalScore)}%
                            </span>
                          )}
                        </div>
                        <p className="text-slate-400 text-xs">
                          {doctor.specialization} · {doctor.city ? `${doctor.city}, ${doctor.country}` : doctor.country}
                        </p>
                        <div className="flex flex-wrap gap-4 text-xs text-slate-500">
                          <span className="inline-flex items-center gap-1"><DashboardIcon name="idCard" className="w-3.5 h-3.5" /> {doctor.licenseNumber}</span>
                          <span className="inline-flex items-center gap-1"><DashboardIcon name="cap" className="w-3.5 h-3.5" /> {doctor.credentialsCount}</span>
                          <span className="inline-flex items-center gap-1"><DashboardIcon name="mail" className="w-3.5 h-3.5" /> {doctor.piUsername ? `@${doctor.piUsername}` : doctor.email}</span>
                          <span className="inline-flex items-center gap-1"><DashboardIcon name="calendar" className="w-3.5 h-3.5" /> {new Date(doctor.createdAt).toLocaleDateString(dateLocale)}</span>
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-2 shrink-0">
                      {doctor.sessionId && (
                        <Link
                          href={`/admin/verification-v2/${doctor.sessionId}`}
                          className="px-3 py-1.5 bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/30 text-sky-300 rounded-xl text-xs transition-all"
                        >
                          <span className="inline-flex items-center gap-1"><DashboardIcon name="shield" className="w-3.5 h-3.5" /> v2</span>
                        </Link>
                      )}
                      <Link
                        href={`/admin/doctors/${doctor.id}/verify`}
                        className="px-3 py-1.5 bg-white/5 hover:bg-white/10 border border-white/10 text-slate-300 rounded-xl text-xs transition-all"
                      >
                        <span className="inline-flex items-center gap-1.5"><DashboardIcon name="file" className="w-3.5 h-3.5" /> {t('review_docs')}</span>
                      </Link>
                      {isPending && (
                        <>
                          <button
                            type="button"
                            disabled={busyId === doctor.id}
                            onClick={() => void handleAction(doctor.id, 'approve')}
                            className="px-3 py-1.5 bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/30 text-emerald-400 rounded-xl text-xs font-medium transition-all disabled:opacity-50"
                          >
                            ✓ {t('approve')}
                          </button>
                          <button
                            type="button"
                            disabled={busyId === doctor.id}
                            onClick={() => setRejectId(rejectId === doctor.id ? null : doctor.id)}
                            className="px-3 py-1.5 bg-red-500/10 hover:bg-red-500/20 border border-red-500/20 text-red-400 rounded-xl text-xs transition-all disabled:opacity-50"
                          >
                            ✗ {t('reject')}
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {rejectId === doctor.id && (
                    <div className="p-4 rounded-xl bg-red-500/5 border border-red-500/20 space-y-3">
                      <textarea
                        rows={2}
                        value={rejectNotes}
                        onChange={(e) => setRejectNotes(e.target.value)}
                        placeholder={t('reject_placeholder')}
                        className="w-full bg-white/5 border border-white/10 rounded-xl px-3.5 py-2 text-white text-sm resize-none focus:outline-none focus:border-red-500/40"
                      />
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={busyId === doctor.id || !rejectNotes.trim()}
                          onClick={() =>
                            void handleAction(doctor.id, 'reject', rejectNotes.trim())
                          }
                          className="px-4 py-2 rounded-xl bg-red-500/20 border border-red-500/30 text-red-300 text-xs font-medium disabled:opacity-50"
                        >
                          {t('confirm_reject')}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setRejectId(null)
                            setRejectNotes('')
                          }}
                          className="px-4 py-2 rounded-xl bg-white/5 border border-white/10 text-slate-400 text-xs"
                        >
                          {t('cancel')}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
