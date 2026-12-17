'use client'

import { useCallback, useEffect, useState } from 'react'
import { useParams } from 'next/navigation'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import DashboardShell from '@/components/dashboard/DashboardShell'
import { useAppLocale } from '@/hooks/useAppLocale'
import { useRequireAuth } from '@/hooks/useRequireAuth'
import { getApiError, isApiSuccess } from '@/lib/api-client'
import { SUPPORT_CATEGORY_LABELS, SUPPORT_PRIORITY_LABELS, SUPPORT_STATUS_LABELS } from '@/lib/support/constants'

interface Message {
  id: string
  body: string
  isStaffReply: boolean
  createdAt: string
  sender: { piUsername?: string | null; email?: string | null; role?: string }
}

interface TicketDetail {
  id: string
  subject: string
  category: keyof typeof SUPPORT_CATEGORY_LABELS
  status: keyof typeof SUPPORT_STATUS_LABELS
  priority: string
  assignedTo?: string | null
  isStaff?: boolean
  messages: Message[]
  user?: { piUsername?: string | null; email?: string | null; role?: string }
}

interface StaffOption {
  id: string
  label: string
}

export default function SupportTicketPage() {
  const { isLoading, isAuthenticated } = useRequireAuth()
  const { dir, dateLocale } = useAppLocale()
  const t = useTranslations('support')
  const params = useParams()
  const id = params?.id as string

  const [ticket, setTicket] = useState<TicketDetail | null>(null)
  const [staff, setStaff] = useState<StaffOption[]>([])
  const [reply, setReply] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState('')

  const isStaff = Boolean(ticket?.isStaff)

  const load = useCallback(async () => {
    if (!id) return
    setLoading(true)
    setErr('')
    try {
      const res = await fetch(`/api/support/tickets/${id}`)
      const json = await res.json()
      const errMsg = getApiError(json)
      if (errMsg) {
        setErr(errMsg)
        return
      }
      setTicket(json.data as TicketDetail)
    } catch {
      setErr(t('loadTicketError'))
    } finally {
      setLoading(false)
    }
  }, [id, t])

  useEffect(() => {
    if (isLoading || !isAuthenticated) return
    void load()
  }, [isLoading, isAuthenticated, load])

  useEffect(() => {
    if (!isStaff || !isAuthenticated) return
    fetch('/api/support/staff')
      .then((r) => r.json())
      .then((json) => {
        if (isApiSuccess(json)) setStaff((json.data as StaffOption[]) ?? [])
      })
      .catch(() => {})
  }, [isStaff, isAuthenticated])

  async function sendReply() {
    if (!reply.trim()) return
    setSaving(true)
    setErr('')
    try {
      const res = await fetch(`/api/support/tickets/${id}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ body: reply }),
      })
      const json = await res.json()
      const errMsg = getApiError(json)
      if (errMsg) {
        setErr(errMsg)
        return
      }
      setReply('')
      void load()
    } catch {
      setErr(t('sendReplyError'))
    } finally {
      setSaving(false)
    }
  }

  async function patchTicket(body: Record<string, unknown>) {
    setErr('')
    const res = await fetch(`/api/support/tickets/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    const json = await res.json()
    const errMsg = getApiError(json)
    if (errMsg) {
      setErr(errMsg)
      return
    }
    void load()
  }

  async function updateStatus(newStatus: string) {
    await patchTicket({ status: newStatus })
  }

  const closed = ticket?.status === 'CLOSED' || ticket?.status === 'RESOLVED'

  return (
    <DashboardShell>
      <div className="max-w-2xl mx-auto px-4 py-8" dir={dir}>
        <Link href="/dashboard/support" className="text-slate-500 text-sm hover:text-white">
          ← {t('backToTickets')}
        </Link>

        {loading ? (
          <p className="text-slate-400 mt-6">{t('loading')}</p>
        ) : !ticket ? (
          <p className="text-red-400 mt-6">{err || t('notFound')}</p>
        ) : (
          <>
            <div className="mt-4 mb-6">
              <h1 className="text-xl font-bold text-white">{ticket.subject}</h1>
              <p className="text-slate-400 text-sm mt-1">
                {t(`categories.${ticket.category}`)} · {t(`statuses.${ticket.status}`)} · {t(`priorities.${ticket.priority}`)}
              </p>
              {isStaff && ticket.user && (
                <p className="text-slate-500 text-xs mt-1">
                  @{ticket.user.piUsername ?? ticket.user.email ?? t('userFallback')}
                  {ticket.user.role ? ` · ${ticket.user.role}` : ''}
                </p>
              )}
            </div>

            {isStaff && (
              <div className="mpi-card p-4 mb-4 space-y-3">
                <div className="flex flex-wrap gap-2">
                  {(closed
                    ? ['OPEN', 'WAITING_SUPPORT']
                    : ['WAITING_USER', 'WAITING_SUPPORT', 'RESOLVED', 'CLOSED']
                  ).map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => void updateStatus(s)}
                      className="px-3 py-1 text-xs rounded-lg border border-slate-700 text-slate-300 hover:border-primary"
                    >
                      {closed ? t('reopenTicket') + ' · ' + t(`statuses.${s}`) : t(`statuses.${s}`)}
                    </button>
                  ))}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="text-xs text-slate-400">
                    {t('priorityLabel')}
                    <select
                      className="mt-1 w-full rounded-lg bg-slate-900 border border-slate-700 text-white px-3 py-2 text-sm"
                      value={ticket.priority}
                      onChange={(e) => void patchTicket({ priority: e.target.value })}
                    >
                      {Object.keys(SUPPORT_PRIORITY_LABELS).map((key) => (
                        <option key={key} value={key}>
                          {t(`priorities.${key}`)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="text-xs text-slate-400">
                    {t('assignedToLabel')}
                    <select
                      className="mt-1 w-full rounded-lg bg-slate-900 border border-slate-700 text-white px-3 py-2 text-sm"
                      value={ticket.assignedTo ?? ''}
                      onChange={(e) => void patchTicket({ assignedTo: e.target.value || null })}
                    >
                      <option value="">{t('unassignedOption')}</option>
                      {staff.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.label}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              </div>
            )}

            <div className="space-y-3 mb-6">
              {ticket.messages.map((m) => (
                <div
                  key={m.id}
                  className={`p-4 rounded-xl border ${
                    m.isStaffReply
                      ? 'bg-primary/10 border-primary/30 ms-0 me-4'
                      : 'bg-slate-900/80 border-slate-700 me-0 ms-4'
                  }`}
                >
                  <p className="text-white text-sm whitespace-pre-wrap">{m.body}</p>
                  <p className="text-slate-500 text-xs mt-2">
                    {m.isStaffReply
                      ? t('staffReplyLabel')
                      : m.sender.piUsername
                        ? `@${m.sender.piUsername}`
                        : t('youLabel')}
                    {' · '}
                    {new Date(m.createdAt).toLocaleString(dateLocale)}
                  </p>
                </div>
              ))}
            </div>

            {err && <p className="text-red-400 text-sm mb-3">{err}</p>}

            {closed ? (
              <div className="mpi-card p-4 text-sm text-slate-400 text-center">
                {t('closedNotice')}
              </div>
            ) : (
              <div className="mpi-card p-4 space-y-3">
                <textarea
                  className="w-full rounded-lg bg-slate-900 border border-slate-700 text-white p-3 min-h-[100px]"
                  placeholder={t('replyPlaceholder')}
                  value={reply}
                  onChange={(e) => setReply(e.target.value)}
                />
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void sendReply()}
                  className="px-4 py-2 rounded-lg bg-primary text-white disabled:opacity-50"
                >
                  {saving ? t('sendingBtn') : t('submitBtn')}
                </button>
              </div>
            )}

            {!isStaff && !closed && (
              <button
                type="button"
                onClick={() => void updateStatus('CLOSED')}
                className="mt-4 text-slate-500 text-sm hover:text-white"
              >
                {t('closeTicket')}
              </button>
            )}
          </>
        )}
      </div>
    </DashboardShell>
  )
}
