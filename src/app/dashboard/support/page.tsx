'use client'

import { useCallback, useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import DashboardShell from '@/components/dashboard/DashboardShell'
import { useAppLocale } from '@/hooks/useAppLocale'
import { useRequireAuth } from '@/hooks/useRequireAuth'
import { getApiError, isApiSuccess } from '@/lib/api-client'
import { SUPPORT_CATEGORY_LABELS, SUPPORT_STATUS_LABELS } from '@/lib/support/constants'
import { DashboardIcon, type DashboardIconName } from '@/components/dashboard/DashboardIcon'

const CATEGORIES = Object.keys(SUPPORT_CATEGORY_LABELS) as (keyof typeof SUPPORT_CATEGORY_LABELS)[]

const CATEGORY_ICONS: Record<keyof typeof SUPPORT_CATEGORY_LABELS, DashboardIconName | 'π'> = {
  ACCOUNT: 'user',
  PAYMENT: 'π',
  VERIFICATION: 'check',
  APPOINTMENT: 'calendar',
  TECHNICAL: 'wrench',
  OTHER: 'message',
}

const STATUS_COLORS: Record<keyof typeof SUPPORT_STATUS_LABELS, string> = {
  OPEN: '#6366f1',
  WAITING_USER: '#f59e0b',
  WAITING_SUPPORT: '#22d3ee',
  RESOLVED: '#10b981',
  CLOSED: '#64748b',
}

const PRIORITY_STYLES: Record<string, string> = {
  URGENT: 'bg-red-500/20 text-red-300 border-red-500/30',
  HIGH: 'bg-amber-500/20 text-amber-300 border-amber-500/30',
  MEDIUM: 'bg-blue-500/15 text-blue-300 border-blue-500/25',
  LOW: 'bg-slate-500/15 text-slate-300 border-slate-500/25',
}

interface TicketRow {
  id: string
  category: keyof typeof SUPPORT_CATEGORY_LABELS
  subject: string
  status: keyof typeof SUPPORT_STATUS_LABELS
  priority: string
  messageCount?: number
  createdAt: string
  user?: { piUsername?: string | null; email?: string | null; role?: string }
  assignee?: { id?: string; piUsername?: string | null; email?: string | null } | null
  lastMessage?: { body: string } | null
}

const PAGE_LIMIT = 20

export default function SupportPage() {
  const { isLoading, isAuthenticated } = useRequireAuth()
  const { dir, dateLocale } = useAppLocale()
  const t = useTranslations('support')
  const router = useRouter()

  const [isStaff, setIsStaff] = useState(false)
  const [tickets, setTickets] = useState<TicketRow[]>([])
  const [counts, setCounts] = useState<Record<string, number>>({})
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(true)
  const [filter, setFilter] = useState('all')
  const [categoryFilter, setCategoryFilter] = useState('all')
  const [priorityFilter, setPriorityFilter] = useState('all')
  const [assignedFilter, setAssignedFilter] = useState('all')
  const [searchInput, setSearchInput] = useState('')
  const [searchQuery, setSearchQuery] = useState('')
  const [showForm, setShowForm] = useState(false)
  const [form, setForm] = useState({ category: 'OTHER', subject: '', body: '' })
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState('')

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setPage(1)
      setSearchQuery(searchInput.trim())
    }, 300)
    return () => window.clearTimeout(timer)
  }, [searchInput])

  const load = useCallback(async () => {
    setLoading(true)
    setErr('')
    try {
      const sp = new URLSearchParams({ page: String(page), limit: String(PAGE_LIMIT) })
      if (filter !== 'all') sp.set('status', filter)
      if (categoryFilter !== 'all') sp.set('category', categoryFilter)
      if (priorityFilter !== 'all') sp.set('priority', priorityFilter)
      if (assignedFilter !== 'all') sp.set('assigned', assignedFilter)
      if (searchQuery) sp.set('q', searchQuery)

      const res = await fetch(`/api/support/tickets?${sp.toString()}`)
      const json = await res.json()
      if (!isApiSuccess(json)) {
        setErr(getApiError(json) ?? t('loadError'))
        setTickets([])
        return
      }
      setTickets((json.data as TicketRow[]) ?? [])
      const meta = json.meta as {
        total?: number
        isStaff?: boolean
        counts?: Record<string, number>
      } | undefined
      setTotal(meta?.total ?? 0)
      if (typeof meta?.isStaff === 'boolean') setIsStaff(meta.isStaff)
      if (meta?.counts) setCounts(meta.counts)
    } catch {
      setErr(t('loadError'))
    } finally {
      setLoading(false)
    }
  }, [page, filter, categoryFilter, priorityFilter, assignedFilter, searchQuery, t])

  useEffect(() => {
    if (isLoading || !isAuthenticated) return
    void load()
  }, [isLoading, isAuthenticated, load])

  async function createTicket() {
    if (!form.subject.trim() || !form.body.trim()) return
    setSaving(true)
    setErr('')
    try {
      const res = await fetch('/api/support/tickets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      })
      const json = await res.json()
      const errMsg = getApiError(json)
      if (errMsg) {
        setErr(errMsg)
        return
      }
      const id = json.data?.id
      setShowForm(false)
      setForm({ category: 'OTHER', subject: '', body: '' })
      if (id) router.push(`/dashboard/support/${id}`)
      else void load()
    } catch {
      setErr(t('createError'))
    } finally {
      setSaving(false)
    }
  }

  const totalPages = Math.max(1, Math.ceil(total / PAGE_LIMIT))

  if (isLoading) {
    return (
      <DashboardShell>
        <div className="min-h-[50vh] flex items-center justify-center">
          <div className="animate-spin w-8 h-8 border-2 border-primary border-t-transparent rounded-full" />
        </div>
      </DashboardShell>
    )
  }

  return (
    <DashboardShell>
      <div className="max-w-5xl mx-auto px-4 py-8" dir={dir}>
        <div className="flex items-center justify-between mb-6 gap-4 flex-wrap">
          <div>
            <h1 className="text-2xl font-bold text-white inline-flex items-center gap-2"><DashboardIcon name="ticket" className="w-6 h-6 text-emerald-400" /> {t('title')}</h1>
            <p className="text-slate-400 text-sm mt-1">
              {isStaff ? t('subtitleStaff') : t('subtitleUser')}
            </p>
          </div>
          {!isStaff && (
            <button
              type="button"
              onClick={() => setShowForm((v) => !v)}
              className="px-4 py-2 rounded-xl bg-primary text-white text-sm font-medium"
            >
              {t('newTicketBtn')}
            </button>
          )}
        </div>

        {showForm && !isStaff && (
          <div className="mpi-card p-5 mb-6 space-y-4">
            <h2 className="text-white font-semibold">{t('createTitle')}</h2>
            <select
              className="w-full rounded-lg bg-slate-900 border border-slate-700 text-white p-2"
              value={form.category}
              onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))}
            >
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {t(`categories.${c}`)}
                </option>
              ))}
            </select>
            <input
              className="w-full rounded-lg bg-slate-900 border border-slate-700 text-white p-2"
              placeholder={t('subjectPlaceholder')}
              value={form.subject}
              onChange={(e) => setForm((f) => ({ ...f, subject: e.target.value }))}
            />
            <textarea
              className="w-full rounded-lg bg-slate-900 border border-slate-700 text-white p-2 min-h-[120px]"
              placeholder={t('bodyPlaceholder')}
              value={form.body}
              onChange={(e) => setForm((f) => ({ ...f, body: e.target.value }))}
            />
            {err && <p className="text-red-400 text-sm">{err}</p>}
            <div className="flex gap-2">
              <button
                type="button"
                disabled={saving}
                onClick={() => void createTicket()}
                className="px-4 py-2 rounded-lg bg-primary text-white disabled:opacity-50"
              >
                {saving ? t('sendingBtn') : t('submitBtn')}
              </button>
              <button type="button" onClick={() => setShowForm(false)} className="text-slate-400 text-sm">
                {t('cancelBtn')}
              </button>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
          <input
            type="search"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder={t('searchPlaceholder')}
            className="rounded-xl bg-slate-900 border border-slate-700 text-white px-3 py-2 text-sm focus:outline-none focus:border-primary"
          />
          <select
            value={categoryFilter}
            onChange={(e) => {
              setPage(1)
              setCategoryFilter(e.target.value)
            }}
            className="rounded-xl bg-slate-900 border border-slate-700 text-white px-3 py-2 text-sm focus:outline-none focus:border-primary"
          >
            <option value="all">{t('filterAllCategories')}</option>
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {t(`categories.${c}`)}
              </option>
            ))}
          </select>
          <select
            value={priorityFilter}
            onChange={(e) => {
              setPage(1)
              setPriorityFilter(e.target.value)
            }}
            className="rounded-xl bg-slate-900 border border-slate-700 text-white px-3 py-2 text-sm focus:outline-none focus:border-primary"
          >
            <option value="all">{t('filterAllPriorities')}</option>
            {(['URGENT', 'HIGH', 'MEDIUM', 'LOW'] as const).map((p) => (
              <option key={p} value={p}>
                {t(`priorities.${p}`)}
              </option>
            ))}
          </select>
          {isStaff && (
            <select
              value={assignedFilter}
              onChange={(e) => {
                setPage(1)
                setAssignedFilter(e.target.value)
              }}
              className="rounded-xl bg-slate-900 border border-slate-700 text-white px-3 py-2 text-sm focus:outline-none focus:border-primary"
            >
              <option value="all">{t('filterAllAssigned')}</option>
              <option value="me">{t('filterAssignedMe')}</option>
              <option value="unassigned">{t('filterUnassigned')}</option>
            </select>
          )}
        </div>

        <div className="flex gap-2 mb-6 flex-wrap">
          {['all', 'WAITING_SUPPORT', 'WAITING_USER', 'OPEN', 'RESOLVED', 'CLOSED'].map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => {
                setPage(1)
                setFilter(s)
              }}
              className={`px-3 py-1.5 rounded-full text-xs border transition-colors flex items-center gap-1.5 ${
                filter === s
                  ? 'bg-primary/20 border-primary text-primary'
                  : 'border-slate-700 text-slate-400 hover:border-slate-500'
              }`}
            >
              <span>{s === 'all' ? t('filterAll') : t(`statuses.${s}`)}</span>
              {typeof counts[s] === 'number' && (
                <span className="px-1.5 py-0.2 rounded-full bg-white/10 text-[10px]">{counts[s]}</span>
              )}
            </button>
          ))}
        </div>

        {err && !showForm && (
          <div className="mb-4 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">
            {err}
          </div>
        )}

        {loading ? (
          <p className="text-slate-400 text-center py-12">{t('loading')}</p>
        ) : tickets.length === 0 ? (
          <div className="mpi-card p-10 text-center text-slate-400">
            <div className="mb-3 flex justify-center text-slate-400"><DashboardIcon name="ticket" className="w-10 h-10" /></div>
            <p>{isStaff ? t('emptyStaff') : t('emptyUser')}</p>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {tickets.map((ticket) => {
                const clr = STATUS_COLORS[ticket.status]
                const priorityStyle = PRIORITY_STYLES[ticket.priority] ?? PRIORITY_STYLES.MEDIUM
                return (
                  <Link
                    key={ticket.id}
                    href={`/dashboard/support/${ticket.id}`}
                    className="block rounded-2xl p-5 transition-all hover:scale-[1.01] hover:shadow-lg"
                    style={{ background: `${clr}12`, border: `1px solid ${clr}35` }}
                  >
                    <div className="flex items-start justify-between gap-3 mb-3">
                      <div
                        className="w-11 h-11 rounded-xl flex items-center justify-center text-xl shrink-0"
                        style={{ background: `${clr}20`, border: `1px solid ${clr}40` }}
                      >
                        {CATEGORY_ICONS[ticket.category] === 'π' ? (
                          <span className="font-bold" style={{ color: clr }}>π</span>
                        ) : (
                          <span style={{ color: clr }}><DashboardIcon name={CATEGORY_ICONS[ticket.category] as DashboardIconName} className="w-5 h-5" /></span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 flex-wrap justify-end">
                        <span className={`text-[11px] px-2 py-0.5 rounded-full border ${priorityStyle}`}>
                          {t(`priorities.${ticket.priority}`)}
                        </span>
                        <span
                          className="text-xs px-2.5 py-1 rounded-full font-medium shrink-0"
                          style={{ background: `${clr}25`, color: clr }}
                        >
                          {t(`statuses.${ticket.status}`)}
                        </span>
                      </div>
                    </div>

                    <p className="text-white font-semibold leading-snug mb-1">{ticket.subject}</p>
                    <p className="text-slate-500 text-xs mb-2">{t(`categories.${ticket.category}`)}</p>

                    {isStaff && ticket.user && (
                      <p className="text-slate-400 text-xs mb-2">
                        @{ticket.user.piUsername ?? ticket.user.email ?? t('userFallback')} · {ticket.user.role}
                        {ticket.assignee && (
                          <span className="text-cyan-400">
                            {' '}
                            <span className="inline-flex items-center gap-1">· <DashboardIcon name="bookmark" className="w-3 h-3" /> {ticket.assignee.piUsername ? `@${ticket.assignee.piUsername}` : ticket.assignee.email}</span>
                          </span>
                        )}
                      </p>
                    )}

                    {ticket.lastMessage && (
                      <p className="text-slate-400 text-sm line-clamp-2 mb-3">{ticket.lastMessage.body}</p>
                    )}

                    <div className="flex items-center justify-between text-slate-500 text-xs">
                      <span>
                        {new Date(ticket.createdAt).toLocaleDateString(dateLocale, {
                          year: 'numeric',
                          month: 'short',
                          day: 'numeric',
                        })}
                      </span>
                      {typeof ticket.messageCount === 'number' && (
                        <span>{t('messagesCount', { count: ticket.messageCount })}</span>
                      )}
                    </div>
                  </Link>
                )
              })}
            </div>

            {totalPages > 1 && (
              <div className="flex items-center justify-center gap-3 mt-8">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="px-4 py-2 rounded-xl border border-slate-700 text-slate-300 text-sm disabled:opacity-40 hover:border-slate-500"
                >
                  {t('prevPage')}
                </button>
                <span className="text-xs text-slate-400">
                  {t('pageInfo', { page, totalPages })}
                </span>
                <button
                  type="button"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="px-4 py-2 rounded-xl border border-slate-700 text-slate-300 text-sm disabled:opacity-40 hover:border-slate-500"
                >
                  {t('nextPage')}
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </DashboardShell>
  )
}
