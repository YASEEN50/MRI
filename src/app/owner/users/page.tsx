'use client'
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Role } from '@prisma/client'
import OwnerSubpageLayout from '@/components/owner/OwnerSubpageLayout'
import { useRequireAuth } from '@/hooks/useRequireAuth'
import { useAppLocale } from '@/hooks/useAppLocale'
import { DashboardIcon, type DashboardIconName } from '@/components/dashboard/DashboardIcon'

interface MemberRow {
  id: string
  displayName: string
  email: string | null
  piUsername: string | null
  phone: string | null
  role: 'CLIENT' | 'DOCTOR' | 'FACILITY' | 'ADMIN'
  isActive: boolean
  approvalStatus: string | null
  profileId: string | null
  city: string | null
  specialization: string | null
  facilityType: string | null
  licenseNumber: string | null
  appointmentsCount: number
  reviewsCount: number
  piCreditBalance: number
  createdAt: string
}

interface RoleCounts {
  all: number
  clients: number
  doctors: number
  facilities: number
  admins: number
  suspended: number
}

type RoleFilter = 'ALL' | 'CLIENT' | 'DOCTOR' | 'FACILITY' | 'ADMIN' | 'SUSPENDED'

const ROLE_BADGE: Record<MemberRow['role'], string> = {
  CLIENT: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30',
  DOCTOR: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  FACILITY: 'bg-blue-500/15 text-blue-300 border-blue-500/30',
  ADMIN: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
}

const APPROVAL_BADGE: Record<string, string> = {
  APPROVED: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  PENDING: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  DOCUMENTS_REVIEW: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
  REJECTED: 'bg-red-500/15 text-red-300 border-red-500/30',
}

export default function OwnerUsersDirectoryPage() {
  const { isLoading, isAuthenticated } = useRequireAuth({ roles: [Role.OWNER] })
  const { dateLocale } = useAppLocale()
  const t = useTranslations('owner.usersDir')

  const [roleFilter, setRoleFilter] = useState<RoleFilter>('ALL')
  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [users, setUsers] = useState<MemberRow[]>([])
  const [total, setTotal] = useState(0)
  const [counts, setCounts] = useState<RoleCounts>({
    all: 0,
    clients: 0,
    doctors: 0,
    facilities: 0,
    admins: 0,
    suspended: 0,
  })
  const [fetching, setFetching] = useState(true)
  const [msg, setMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null)

  const [actionTarget, setActionTarget] = useState<{
    user: MemberRow
    type: 'suspend' | 'unsuspend' | 'revoke-verification'
  } | null>(null)
  const [reason, setReason] = useState('')
  const [acting, setActing] = useState(false)

  const limit = 25

  const load = useCallback(async () => {
    setFetching(true)
    try {
      const params = new URLSearchParams({
        page: String(page),
        limit: String(limit),
      })
      if (roleFilter === 'SUSPENDED') {
        params.set('status', 'SUSPENDED')
      } else if (roleFilter !== 'ALL') {
        params.set('role', roleFilter)
      }
      if (search.trim()) {
        params.set('search', search.trim())
      }
      const res = await fetch(`/api/owner/users?${params.toString()}`, { cache: 'no-store' })
      const json = await res.json().catch(() => null)
      if (json?.success) {
        setUsers(Array.isArray(json.data) ? json.data : [])
        setTotal(Number(json.meta?.total ?? 0))
        if (json.meta?.counts) {
          setCounts(json.meta.counts)
        }
      }
    } catch {
      setMsg({ type: 'error', text: t('load_error') })
    } finally {
      setFetching(false)
    }
  }, [page, roleFilter, search, t])

  useEffect(() => {
    if (isLoading || !isAuthenticated) return
    void load()
  }, [isLoading, isAuthenticated, load])

  function switchTab(next: RoleFilter) {
    setRoleFilter(next)
    setPage(1)
  }

  function submitSearch(e: React.FormEvent) {
    e.preventDefault()
    setSearch(searchInput.trim())
    setPage(1)
  }

  function clearSearch() {
    setSearchInput('')
    setSearch('')
    setPage(1)
  }

  async function confirmAction() {
    if (!actionTarget) return
    const needsReason =
      actionTarget.type === 'suspend' || actionTarget.type === 'revoke-verification'
    if (needsReason && reason.trim().length < 3) {
      setMsg({ type: 'error', text: t('reason_required') })
      return
    }
    setActing(true)
    setMsg(null)
    try {
      const res = await fetch(
        `/api/owner/users/${actionTarget.user.id}/${actionTarget.type}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(needsReason ? { reason: reason.trim() } : {}),
        },
      )
      const json = await res.json().catch(() => null)
      if (!res.ok || json?.data?.error || json?.success === false) {
        setMsg({
          type: 'error',
          text: json?.data?.message ?? json?.error?.message ?? t('action_error'),
        })
        return
      }
      setMsg({
        type: 'success',
        text: json?.data?.message ?? t('action_done'),
      })
      setActionTarget(null)
      setReason('')
      await load()
    } catch {
      setMsg({ type: 'error', text: t('action_error') })
    } finally {
      setActing(false)
    }
  }

  const totalPages = Math.max(1, Math.ceil(total / limit))

  const tabs: Array<{ key: RoleFilter; label: string; count: number; icon: DashboardIconName }> = [
    { key: 'ALL', label: t('tab_all'), count: counts.all, icon: 'users' },
    { key: 'CLIENT', label: t('tab_clients'), count: counts.clients, icon: 'user' },
    { key: 'DOCTOR', label: t('tab_doctors'), count: counts.doctors, icon: 'doctor' },
    { key: 'FACILITY', label: t('tab_facilities'), count: counts.facilities, icon: 'hospital' },
    { key: 'ADMIN', label: t('tab_admins'), count: counts.admins, icon: 'shield' },
    { key: 'SUSPENDED', label: t('tab_suspended'), count: counts.suspended, icon: 'ban' },
  ]

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="animate-spin w-10 h-10 border-2 border-primary border-t-transparent rounded-full" />
      </div>
    )
  }

  return (
    <OwnerSubpageLayout
      title={t('title')}
      subtitle={t('subtitle')}
      maxWidth="7xl"
    >
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 mb-6">
        {tabs.map((tab) => {
          const active = roleFilter === tab.key
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => switchTab(tab.key)}
              className={`p-3.5 rounded-xl border text-start transition-all ${
                active
                  ? 'bg-primary/20 border-primary/50 text-white'
                  : 'bg-white/[0.03] border-white/[0.08] text-slate-300 hover:bg-white/[0.06]'
              }`}
            >
              <div className="flex items-center justify-between gap-2 mb-1">
                <DashboardIcon name={tab.icon} className="w-5 h-5" />
                <span className="text-lg font-bold text-white">
                  {tab.count.toLocaleString(dateLocale)}
                </span>
              </div>
              <p className="text-xs font-medium truncate">{tab.label}</p>
            </button>
          )
        })}
      </div>

      <form onSubmit={submitSearch} className="flex flex-wrap items-center gap-2.5 mb-5">
        <input
          type="text"
          value={searchInput}
          onChange={(e) => setSearchInput(e.target.value)}
          placeholder={t('search_placeholder')}
          className="flex-1 min-w-[240px] bg-white/5 border border-white/15 rounded-xl px-4 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-primary"
        />
        <button
          type="submit"
          className="px-4 py-2.5 rounded-xl text-sm font-medium bg-primary hover:bg-primary/90 text-white transition-all"
        >
          {t('search_btn')}
        </button>
        {search && (
          <button
            type="button"
            onClick={clearSearch}
            className="px-3.5 py-2.5 rounded-xl text-sm bg-white/5 hover:bg-white/10 text-slate-300 border border-white/10"
          >
            {t('clear_btn')}
          </button>
        )}
        <span className="text-xs text-slate-400 ms-auto">
          {t('matching_count', { count: total.toLocaleString(dateLocale) })}
        </span>
      </form>

      {msg && (
        <div
          className={`mb-4 px-4 py-3 rounded-xl text-sm border ${
            msg.type === 'success'
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
              : 'bg-red-500/10 border-red-500/30 text-red-300'
          }`}
        >
          {msg.text}
        </div>
      )}

      {actionTarget && (
        <div className="mb-5 p-4 rounded-2xl bg-slate-900/90 border border-amber-500/40 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-semibold text-white">
              {actionTarget.type === 'suspend'
                ? t('confirm_suspend_title', { name: actionTarget.user.displayName })
                : actionTarget.type === 'unsuspend'
                  ? t('confirm_unsuspend_title', { name: actionTarget.user.displayName })
                  : t('confirm_revoke_title', { name: actionTarget.user.displayName })}
            </p>
            <button
              type="button"
              onClick={() => { setActionTarget(null); setReason('') }}
              className="text-xs text-slate-400 hover:text-white"
            >
              {t('cancel_btn')}
            </button>
          </div>
          {(actionTarget.type === 'suspend' || actionTarget.type === 'revoke-verification') && (
            <input
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={t('reason_placeholder')}
              className="w-full bg-white/5 border border-white/15 rounded-xl px-3.5 py-2 text-sm text-white placeholder:text-slate-500"
            />
          )}
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={acting}
              onClick={() => void confirmAction()}
              className="px-4 py-2 rounded-xl text-xs font-semibold bg-red-600 hover:bg-red-500 text-white disabled:opacity-50"
            >
              {acting ? '...' : t('confirm_btn')}
            </button>
            <button
              type="button"
              disabled={acting}
              onClick={() => { setActionTarget(null); setReason('') }}
              className="px-4 py-2 rounded-xl text-xs bg-white/5 hover:bg-white/10 text-slate-300"
            >
              {t('cancel_btn')}
            </button>
          </div>
        </div>
      )}

      {fetching ? (
        <div className="py-16 flex justify-center">
          <div className="animate-spin w-8 h-8 border-2 border-primary border-t-transparent rounded-full" />
        </div>
      ) : users.length === 0 ? (
        <div className="py-16 text-center rounded-2xl bg-white/[0.02] border border-white/[0.08] text-slate-400 text-sm">
          {t('empty')}
        </div>
      ) : (
        <div className="space-y-3">
          {users.map((u) => (
            <div
              key={u.id}
              className="rounded-2xl p-4 bg-white/[0.03] border border-white/[0.08] flex flex-col lg:flex-row lg:items-center justify-between gap-4"
            >
              <div className="space-y-1.5 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-white font-semibold text-sm truncate">
                    {u.displayName}
                  </span>
                  <span className={`px-2 py-0.5 rounded-lg text-[11px] font-medium border ${ROLE_BADGE[u.role]}`}>
                    {t(`role_${u.role.toLowerCase()}`)}
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-lg text-[11px] font-medium border ${
                      u.isActive
                        ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/25'
                        : 'bg-red-500/15 text-red-300 border-red-500/30'
                    }`}
                  >
                    {u.isActive ? t('status_active') : t('status_suspended')}
                  </span>
                  {u.approvalStatus && (
                    <span
                      className={`px-2 py-0.5 rounded-lg text-[11px] font-medium border ${
                        APPROVAL_BADGE[u.approvalStatus] ?? 'bg-white/5 text-slate-300 border-white/10'
                      }`}
                    >
                      {t(`approval_${u.approvalStatus.toLowerCase()}`)}
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-400">
                  {u.piUsername && <span dir="ltr">@{u.piUsername}</span>}
                  {u.email && <span dir="ltr">{u.email}</span>}
                  {u.phone && <span dir="ltr">{u.phone}</span>}
                  {u.city && <span className="inline-flex items-center gap-1"><DashboardIcon name="pin" className="w-3.5 h-3.5" /> {u.city}</span>}
                  {u.specialization && <span className="inline-flex items-center gap-1"><DashboardIcon name="stethoscope" className="w-3.5 h-3.5" /> {u.specialization}</span>}
                  {u.licenseNumber && <span className="inline-flex items-center gap-1"><DashboardIcon name="idCard" className="w-3.5 h-3.5" /> {u.licenseNumber}</span>}
                </div>

                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-500">
                  <span>{t('appointments_count', { count: u.appointmentsCount })}</span>
                  <span>{t('reviews_count', { count: u.reviewsCount })}</span>
                  {u.piCreditBalance > 0 && (
                    <span className="text-sky-300" dir="ltr">
                      {t('credit_balance', { amount: u.piCreditBalance.toFixed(4) })}
                    </span>
                  )}
                  <span>
                    {t('joined_at')}: {new Date(u.createdAt).toLocaleDateString(dateLocale)}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {u.role === 'DOCTOR' && u.profileId && (
                  <Link
                    href={`/admin/doctors/${u.profileId}/verify`}
                    className="px-3 py-1.5 rounded-xl text-xs bg-white/5 hover:bg-white/10 text-slate-200 border border-white/10"
                  >
                    {t('inspect_btn')}
                  </Link>
                )}
                {u.role === 'FACILITY' && u.profileId && (
                  <Link
                    href={`/admin/facilities/${u.profileId}/verify`}
                    className="px-3 py-1.5 rounded-xl text-xs bg-white/5 hover:bg-white/10 text-slate-200 border border-white/10"
                  >
                    {t('inspect_btn')}
                  </Link>
                )}
                {u.role === 'ADMIN' && (
                  <Link
                    href={`/owner/admins/${u.id}`}
                    className="px-3 py-1.5 rounded-xl text-xs bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/30"
                  >
                    {t('permissions_btn')}
                  </Link>
                )}
                {u.approvalStatus === 'APPROVED' && (
                  <button
                    type="button"
                    onClick={() => { setActionTarget({ user: u, type: 'revoke-verification' }); setReason('') }}
                    className="px-3 py-1.5 rounded-xl text-xs bg-orange-500/15 hover:bg-orange-500/25 text-orange-300 border border-orange-500/30"
                  >
                    {t('revoke_btn')}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setActionTarget({
                      user: u,
                      type: u.isActive ? 'suspend' : 'unsuspend',
                    })
                    setReason('')
                  }}
                  className={`px-3 py-1.5 rounded-xl text-xs border ${
                    u.isActive
                      ? 'bg-red-500/15 hover:bg-red-500/25 text-red-300 border-red-500/30'
                      : 'bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border-emerald-500/30'
                  }`}
                >
                  {u.isActive ? t('suspend_btn') : t('unsuspend_btn')}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {totalPages > 1 && (
        <div className="flex items-center justify-center gap-3 mt-6">
          <button
            type="button"
            disabled={page <= 1 || fetching}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="px-4 py-2 rounded-xl text-xs bg-white/5 hover:bg-white/10 text-slate-200 border border-white/10 disabled:opacity-40"
          >
            {t('prev_page')}
          </button>
          <span className="text-xs text-slate-400">
            {page} / {totalPages}
          </span>
          <button
            type="button"
            disabled={page >= totalPages || fetching}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            className="px-4 py-2 rounded-xl text-xs bg-white/5 hover:bg-white/10 text-slate-200 border border-white/10 disabled:opacity-40"
          >
            {t('next_page')}
          </button>
        </div>
      )}
    </OwnerSubpageLayout>
  )
}
