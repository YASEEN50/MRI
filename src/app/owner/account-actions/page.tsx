'use client'

import { useEffect, useState } from 'react'
import { useSession } from 'next-auth/react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { useAppLocale } from '@/hooks/useAppLocale'
import OwnerSubpageLayout from '@/components/owner/OwnerSubpageLayout'

type UserRow = {
  id: string
  email: string | null
  piUsername: string | null
  role: string
  isActive: boolean
  doctorProfile?: {
    id: string
    firstName: string
    lastName: string
    approvalStatus: string
  } | null
  facilityProfile?: {
    id: string
    name: string
    approvalStatus: string
  } | null
}

const ROLE_KEYS = new Set(['DOCTOR', 'FACILITY', 'CLIENT', 'ADMIN'])
const APPROVAL_KEYS = new Set(['APPROVED', 'PENDING', 'DOCUMENTS_REVIEW', 'REJECTED'])

export default function OwnerAccountActionsPage() {
  const { data: session, status } = useSession()
  const router = useRouter()
  const t = useTranslations('ownerAccountActions')
  const { dir } = useAppLocale()
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<UserRow[]>([])
  const [selected, setSelected] = useState<UserRow | null>(null)
  const [reason, setReason] = useState('')
  const [loading, setLoading] = useState(false)
  const [acting, setActing] = useState(false)
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null)

  useEffect(() => {
    if (status === 'unauthenticated') router.push('/login')
    if (status === 'authenticated' && session?.user?.role !== 'OWNER') router.push('/unauthorized')
  }, [status, session, router])

  async function handleSearch(opts?: { preserveSelectedId?: string }) {
    if (query.trim().length < 2) return
    setLoading(true)
    setMessage(null)
    if (!opts?.preserveSelectedId) setSelected(null)
    try {
      const res = await fetch(`/api/owner/users/search?q=${encodeURIComponent(query.trim())}`)
      const data = await res.json()
      const fresh = (data.data ?? []) as UserRow[]
      setResults(fresh)
      if (opts?.preserveSelectedId) {
        setSelected(fresh.find(u => u.id === opts.preserveSelectedId) ?? null)
      }
    } finally {
      setLoading(false)
    }
  }

  async function runAction(action: 'suspend' | 'unsuspend' | 'revoke-verification') {
    if (!selected) return
    if ((action === 'suspend' || action === 'revoke-verification') && reason.trim().length < 3) {
      setMessage({ type: 'error', text: t('reasonTooShort') })
      return
    }

    const labels = {
      suspend: t('actions.suspend'),
      unsuspend: t('actions.unsuspend'),
      'revoke-verification': t('actions.revokeVerification'),
    }
    if (!confirm(t('confirmAction', { action: labels[action] }))) return

    setActing(true)
    setMessage(null)
    try {
      const res = await fetch(`/api/owner/users/${selected.id}/${action}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          action === 'unsuspend' ? { notes: reason || undefined } : { reason: reason.trim() },
        ),
      })
      const data = await res.json()
      if (data.success && !data.data?.error) {
        setMessage({ type: 'success', text: data.data?.message ?? t('successGeneric') })
        setReason('')
        await handleSearch({ preserveSelectedId: selected.id })
      } else {
        setMessage({ type: 'error', text: data.error?.message || data.data?.message || t('errorGeneric') })
      }
    } catch {
      setMessage({ type: 'error', text: t('connectionError') })
    } finally {
      setActing(false)
    }
  }

  const displayName = (u: UserRow) =>
    u.doctorProfile
      ? t('doctorPrefix', { name: `${u.doctorProfile.firstName} ${u.doctorProfile.lastName}` })
      : u.facilityProfile?.name
        ?? (u.piUsername
          ? `@${u.piUsername}`
          : u.email ?? u.id.slice(0, 8))

  const verificationStatus = (u: UserRow) =>
    u.doctorProfile?.approvalStatus ?? u.facilityProfile?.approvalStatus ?? null

  const canRevoke = (u: UserRow) => verificationStatus(u) === 'APPROVED'

  return (
    <OwnerSubpageLayout
      title={t('title')}
      subtitle={t('subtitle')}
      maxWidth="4xl"
    >
      <Link href="/owner" className="text-slate-500 hover:text-slate-300 text-sm mb-4 inline-block">
        {dir === 'rtl' ? '→' : '←'} {t('backToOwner')}
      </Link>

      {message && (
        <div
          className={`mb-6 px-4 py-3 rounded-xl text-sm font-medium ${
            message.type === 'success'
              ? 'bg-emerald-500/10 border border-emerald-500/20 text-emerald-400'
              : 'bg-red-500/10 border border-red-500/20 text-red-400'
          }`}
        >
          {message.text}
        </div>
      )}

      <div className="bg-white/[0.03] border border-white/[0.08] rounded-2xl p-5 mb-6">
        <h3 className="text-white font-semibold mb-3">{t('searchTitle')}</h3>
        <p className="text-slate-400 text-xs mb-3">
          {t('searchHint')}
        </p>
        <div className="flex gap-2">
          <input
            value={query}
            onChange={e => setQuery(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && handleSearch()}
            placeholder={t('searchPlaceholder')}
            className="flex-1 bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-white text-sm focus:outline-none focus:border-emerald-500/50"
          />
          <button
            type="button"
            onClick={() => void handleSearch()}
            disabled={loading || query.trim().length < 2}
            className="px-5 py-2.5 bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-white rounded-xl text-sm font-medium"
          >
            {loading ? '...' : t('searchBtn')}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="space-y-2">
          {results.length === 0 && !loading && (
            <p className="text-slate-500 text-sm text-center py-8">{t('noResults')}</p>
          )}
          {results.map(u => (
            <button
              key={u.id}
              type="button"
              onClick={() => { setSelected(u); setReason('') }}
              className={`w-full text-start rounded-2xl p-4 border transition-all ${
                selected?.id === u.id
                  ? 'bg-emerald-500/10 border-emerald-500/30'
                  : 'bg-white/[0.03] border-white/[0.08] hover:bg-white/[0.05]'
              }`}
            >
              <div className="flex items-center justify-between gap-2 mb-1">
                <span className="text-white font-medium text-sm">{displayName(u)}</span>
                <span className="text-xs text-slate-400">{ROLE_KEYS.has(u.role) ? t(`roles.${u.role}`) : u.role}</span>
              </div>
              <div className="flex flex-wrap gap-2 text-xs">
                <span className={u.isActive ? 'text-emerald-400' : 'text-red-400'}>
                  {u.isActive ? t('statusActive') : t('statusSuspended')}
                </span>
                {verificationStatus(u) && (
                  <span className="text-slate-400">
                    {APPROVAL_KEYS.has(verificationStatus(u)!) ? t(`approvals.${verificationStatus(u)!}`) : verificationStatus(u)}
                  </span>
                )}
              </div>
            </button>
          ))}
        </div>

        <div className="sticky top-6">
          {selected ? (
            <div className="bg-white/[0.03] border border-white/[0.08] rounded-2xl p-5">
              <h3 className="text-white font-semibold mb-4">{t('actionsHeading', { name: displayName(selected) })}</h3>

              <textarea
                value={reason}
                onChange={e => setReason(e.target.value)}
                rows={3}
                placeholder={t('reasonPlaceholder')}
                className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-white text-sm mb-4 focus:outline-none focus:border-emerald-500/50 resize-none"
              />

              <div className="space-y-2">
                {selected.isActive ? (
                  <button
                    type="button"
                    disabled={acting}
                    onClick={() => runAction('suspend')}
                    className="w-full py-3 rounded-xl text-sm font-semibold bg-red-500/20 border border-red-500/30 text-red-300 hover:bg-red-500/30 disabled:opacity-50"
                  >
                    {t('suspendBtn')}
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={acting}
                    onClick={() => runAction('unsuspend')}
                    className="w-full py-3 rounded-xl text-sm font-semibold bg-emerald-500/20 border border-emerald-500/30 text-emerald-300 hover:bg-emerald-500/30 disabled:opacity-50"
                  >
                    {t('unsuspendBtn')}
                  </button>
                )}

                {canRevoke(selected) && (
                  <button
                    type="button"
                    disabled={acting}
                    onClick={() => runAction('revoke-verification')}
                    className="w-full py-3 rounded-xl text-sm font-semibold bg-amber-500/20 border border-amber-500/30 text-amber-300 hover:bg-amber-500/30 disabled:opacity-50"
                  >
                    {t('revokeBtn')}
                  </button>
                )}
              </div>

              <p className="text-slate-500 text-xs mt-4 leading-relaxed">
                {t('helpNote')}
              </p>
            </div>
          ) : (
            <div className="bg-white/[0.02] border border-white/[0.06] rounded-2xl p-8 text-center">
              <p className="text-slate-400 text-sm">{t('selectPrompt')}</p>
            </div>
          )}
        </div>
      </div>
    </OwnerSubpageLayout>
  )
}
