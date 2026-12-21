'use client'

import { useCallback, useEffect, useState } from 'react'
import { useSession } from 'next-auth/react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import Navbar from '@/components/common/Navbar'
import { useAppLocale } from '@/hooks/useAppLocale'
import { DashboardIcon } from '@/components/dashboard/DashboardIcon'

interface FacilityRow {
  id: string
  name: string
  type: string
  licenseNumber: string
  licenseExpiryDate?: string | null
  approvalStatus: string
  approvalNotes?: string | null
  city: string
  country: string
  phone?: string | null
  email?: string | null
  piUsername?: string | null
  doctorsCount: number
  hasOwnershipDoc: boolean
  hasLicenseDoc: boolean
  createdAt: string
}

const STATUS_BADGE: Record<string, string> = {
  DOCUMENTS_REVIEW: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  PENDING: 'bg-slate-500/15 text-slate-300 border-slate-500/30',
  APPROVED: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  REJECTED: 'bg-red-500/15 text-red-400 border-red-500/30',
}

function expiryBadgeState(iso?: string | null): 'expired' | 'soon' | null {
  if (!iso) return null
  const ms = new Date(iso).getTime() - Date.now()
  if (Number.isNaN(ms)) return null
  if (ms < 0) return 'expired'
  if (ms <= 30 * 24 * 60 * 60 * 1000) return 'soon'
  return null
}

export default function AdminFacilitiesPage() {
  const { data: session, status } = useSession()
  const router = useRouter()
  const { locale, dir, dateLocale } = useAppLocale()
  const t = useTranslations('adminPanel.facilities')

  const [facilities, setFacilities] = useState<FacilityRow[]>([])
  const [total, setTotal] = useState(0)
  const [filter, setFilter] = useState<'PENDING_ALL' | 'APPROVED' | 'REJECTED' | 'ALL'>('PENDING_ALL')
  const [search, setSearch] = useState('')
  const [loading, setLoading] = useState(true)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [rejectId, setRejectId] = useState<string | null>(null)
  const [rejectReason, setRejectReason] = useState('')
  const [banner, setBanner] = useState('')

  const loadFacilities = useCallback(async () => {
    setLoading(true)
    try {
      const qs = new URLSearchParams({ status: filter, limit: '50' })
      if (search.trim()) qs.set('search', search.trim())
      const res = await fetch(`/api/admin/facilities?${qs.toString()}`, { cache: 'no-store' })
      const json = await res.json()
      setFacilities(Array.isArray(json.data) ? json.data : [])
      setTotal(json.meta?.total ?? 0)
    } catch {
      setFacilities([])
    } finally {
      setLoading(false)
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
    if (session) void loadFacilities()
  }, [session, status, router, loadFacilities])

  async function handleAction(id: string, action: 'approve' | 'reject', notes?: string) {
    setBusyId(id)
    setBanner('')
    try {
      const res = await fetch(`/api/admin/facilities/${id}/approve`, {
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
      setRejectReason('')
      setBanner(action === 'approve' ? t('approved_msg') : t('rejected_msg'))
      await loadFacilities()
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
          {(['PENDING_ALL', 'APPROVED', 'REJECTED', 'ALL'] as const).map((st) => (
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

        {loading ? (
          <div className="flex justify-center py-20">
            <div className="animate-spin w-8 h-8 border-2 border-emerald-500 border-t-transparent rounded-full" />
          </div>
        ) : facilities.length === 0 ? (
          <div className="text-center py-20 bg-white/[0.03] border border-white/[0.08] rounded-2xl">
            <div className="mb-3 flex justify-center text-slate-400"><DashboardIcon name="hospital" className="w-10 h-10" /></div>
            <p className="text-slate-400 text-sm">{t('empty')}</p>
          </div>
        ) : (
          <div className="space-y-4">
            {facilities.map((fac) => {
              const expState = expiryBadgeState(fac.licenseExpiryDate)
              const isPending =
                fac.approvalStatus === 'PENDING' || fac.approvalStatus === 'DOCUMENTS_REVIEW'
              return (
                <div
                  key={fac.id}
                  className="bg-white/[0.03] border border-white/[0.08] rounded-2xl p-5 space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div className="space-y-1.5 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`px-2.5 py-0.5 rounded-full border text-xs font-medium ${STATUS_BADGE[fac.approvalStatus] ?? STATUS_BADGE.PENDING}`}
                        >
                          {t(`status_${fac.approvalStatus.toLowerCase()}`)}
                        </span>
                        <span className="text-xs px-2 py-0.5 rounded-full bg-white/5 text-slate-300">
                          {fac.type}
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
                      </div>
                      <h3 className="text-white font-semibold text-base">{fac.name}</h3>
                      <div className="flex flex-wrap gap-4 text-xs text-slate-400">
                        <span className="inline-flex items-center gap-1"><DashboardIcon name="pin" className="w-3.5 h-3.5" /> {fac.city}, {fac.country}</span>
                        <span className="inline-flex items-center gap-1"><DashboardIcon name="idCard" className="w-3.5 h-3.5" /> {fac.licenseNumber}</span>
                        <span className="inline-flex items-center gap-1"><DashboardIcon name="doctor" className="w-3.5 h-3.5" /> {fac.doctorsCount}</span>
                        <span className="inline-flex items-center gap-1"><DashboardIcon name="mail" className="w-3.5 h-3.5" /> {fac.piUsername ? `@${fac.piUsername}` : fac.email}</span>
                        <span className="inline-flex items-center gap-1"><DashboardIcon name="calendar" className="w-3.5 h-3.5" /> {new Date(fac.createdAt).toLocaleDateString(dateLocale)}</span>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-2 shrink-0">
                      <Link
                        href={`/admin/facilities/${fac.id}/verify`}
                        className="px-3.5 py-2 rounded-xl text-xs font-medium bg-white/5 hover:bg-white/10 border border-white/10 text-slate-200"
                      >
                        <span className="inline-flex items-center gap-1.5"><DashboardIcon name="file" className="w-3.5 h-3.5" /> {t('review_docs')}</span>
                      </Link>
                      {isPending && (
                        <>
                          <button
                            type="button"
                            disabled={busyId === fac.id}
                            onClick={() => void handleAction(fac.id, 'approve')}
                            className="px-3.5 py-2 rounded-xl text-xs font-medium bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/35 text-emerald-300 disabled:opacity-50"
                          >
                            ✓ {t('approve')}
                          </button>
                          <button
                            type="button"
                            disabled={busyId === fac.id}
                            onClick={() => setRejectId(rejectId === fac.id ? null : fac.id)}
                            className="px-3.5 py-2 rounded-xl text-xs font-medium bg-red-500/15 hover:bg-red-500/25 border border-red-500/30 text-red-400 disabled:opacity-50"
                          >
                            ✗ {t('reject')}
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {rejectId === fac.id && (
                    <div className="p-4 rounded-xl bg-red-500/5 border border-red-500/20 space-y-3">
                      <textarea
                        rows={2}
                        value={rejectReason}
                        onChange={(e) => setRejectReason(e.target.value)}
                        placeholder={t('reject_placeholder')}
                        className="w-full bg-white/5 border border-white/10 rounded-xl px-3.5 py-2 text-white text-sm resize-none focus:outline-none focus:border-red-500/40"
                      />
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={busyId === fac.id || !rejectReason.trim()}
                          onClick={() =>
                            void handleAction(fac.id, 'reject', rejectReason.trim())
                          }
                          className="px-4 py-2 rounded-xl bg-red-500/20 border border-red-500/30 text-red-300 text-xs font-medium disabled:opacity-50"
                        >
                          {t('confirm_reject')}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setRejectId(null)
                            setRejectReason('')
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
