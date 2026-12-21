'use client'

import { useCallback, useEffect, useState } from 'react'
import { useSession } from 'next-auth/react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import Navbar from '@/components/common/Navbar'
import { useAppLocale } from '@/hooks/useAppLocale'
import { DashboardIcon } from '@/components/dashboard/DashboardIcon'

interface AdminTaskRow {
  id: string
  title: string
  description?: string | null
  category: string
  priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT'
  status: 'PENDING' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED'
  notes?: string | null
  dueDate?: string | null
  completedAt?: string | null
  createdAt: string
  assigner?: { email?: string | null; piUsername?: string | null } | null
}

const PRIORITY_BADGE: Record<string, string> = {
  URGENT: 'bg-red-500/15 text-red-400 border-red-500/30',
  HIGH: 'bg-orange-500/15 text-orange-400 border-orange-500/30',
  MEDIUM: 'bg-amber-500/15 text-amber-400 border-amber-500/30',
  LOW: 'bg-slate-500/15 text-slate-300 border-slate-500/30',
}

const STATUS_BADGE: Record<string, string> = {
  PENDING: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
  IN_PROGRESS: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  COMPLETED: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  CANCELLED: 'bg-slate-500/15 text-slate-400 border-slate-500/30',
}

export default function AdminTasksPage() {
  const { data: session, status } = useSession()
  const router = useRouter()
  const { locale, dir, dateLocale } = useAppLocale()
  const t = useTranslations('adminPanel.tasks')

  const [tasks, setTasks] = useState<AdminTaskRow[]>([])
  const [filter, setFilter] = useState<'ALL' | 'PENDING' | 'IN_PROGRESS' | 'COMPLETED'>('ALL')
  const [loading, setLoading] = useState(true)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [notesDraft, setNotesDraft] = useState<Record<string, string>>({})
  const [banner, setBanner] = useState('')

  const loadTasks = useCallback(async () => {
    setLoading(true)
    try {
      const qs = filter === 'ALL' ? 'mine=true' : `mine=true&status=${filter}`
      const res = await fetch(`/api/admin/tasks?${qs}`, { cache: 'no-store' })
      const json = await res.json()
      if (json.success && Array.isArray(json.data)) {
        setTasks(json.data)
      } else {
        setTasks([])
      }
    } catch {
      setTasks([])
    } finally {
      setLoading(false)
    }
  }, [filter])

  useEffect(() => {
    if (status === 'unauthenticated') {
      router.push('/login')
      return
    }
    if (session && !['ADMIN', 'OWNER'].includes(session.user.role)) {
      router.push('/unauthorized')
      return
    }
    if (session) void loadTasks()
  }, [session, status, router, loadTasks])

  async function updateTask(id: string, nextStatus: 'IN_PROGRESS' | 'COMPLETED') {
    setBusyId(id)
    setBanner('')
    try {
      const notes = notesDraft[id]?.trim()
      const res = await fetch(`/api/admin/tasks/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          status: nextStatus,
          ...(notes ? { notes } : {}),
        }),
      })
      const json = await res.json()
      if (!res.ok || !json.success || json.data?.error) {
        setBanner(json.error?.message ?? json.data?.message ?? t('update_error'))
        return
      }
      setBanner(t('update_success'))
      await loadTasks()
    } catch {
      setBanner(t('update_error'))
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
            <p className="text-slate-400 text-sm mt-1">{t('subtitle')}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {(['ALL', 'PENDING', 'IN_PROGRESS', 'COMPLETED'] as const).map((st) => (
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
        ) : tasks.length === 0 ? (
          <div className="text-center py-20 bg-white/[0.03] border border-white/[0.08] rounded-2xl">
            <div className="mb-3 flex justify-center text-slate-400"><DashboardIcon name="clipboard" className="w-10 h-10" /></div>
            <p className="text-slate-400 text-sm">{t('empty')}</p>
          </div>
        ) : (
          <div className="space-y-4">
            {tasks.map((task) => {
              const draft = notesDraft[task.id] ?? task.notes ?? ''
              const isClosed = task.status === 'COMPLETED' || task.status === 'CANCELLED'
              return (
                <div
                  key={task.id}
                  className="bg-white/[0.03] border border-white/[0.08] rounded-2xl p-5 space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`px-2.5 py-0.5 rounded-full border text-xs font-medium ${PRIORITY_BADGE[task.priority] ?? PRIORITY_BADGE.MEDIUM}`}
                        >
                          {t(`priority_${task.priority.toLowerCase()}`)}
                        </span>
                        <span
                          className={`px-2.5 py-0.5 rounded-full border text-xs font-medium ${STATUS_BADGE[task.status] ?? STATUS_BADGE.PENDING}`}
                        >
                          {t(`status_${task.status.toLowerCase()}`)}
                        </span>
                        <span className="text-xs text-slate-500">{task.category}</span>
                      </div>
                      <h3 className="text-white font-semibold text-base">{task.title}</h3>
                      {task.description && (
                        <p className="text-slate-300 text-sm whitespace-pre-wrap">{task.description}</p>
                      )}
                      <div className="flex flex-wrap items-center gap-4 text-xs text-slate-500 pt-1">
                        <span>
                          {t('assigned_at')}: {new Date(task.createdAt).toLocaleDateString(dateLocale)}
                        </span>
                        {task.dueDate && (
                          <span className="text-amber-300">
                            {t('due_at')}: {new Date(task.dueDate).toLocaleDateString(dateLocale)}
                          </span>
                        )}
                        {task.assigner && (
                          <span>
                            {t('assigned_by')}: {task.assigner.piUsername ? `@${task.assigner.piUsername}` : task.assigner.email}
                          </span>
                        )}
                      </div>
                    </div>

                    {!isClosed && (
                      <div className="flex flex-wrap gap-2 shrink-0">
                        {task.status === 'PENDING' && (
                          <button
                            type="button"
                            disabled={busyId === task.id}
                            onClick={() => void updateTask(task.id, 'IN_PROGRESS')}
                            className="px-3.5 py-2 rounded-xl text-xs font-medium bg-amber-500/15 border border-amber-500/30 text-amber-300 hover:bg-amber-500/25 disabled:opacity-50"
                          >
                            {t('start_btn')}
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={busyId === task.id}
                          onClick={() => void updateTask(task.id, 'COMPLETED')}
                          className="px-3.5 py-2 rounded-xl text-xs font-medium bg-emerald-500/20 border border-emerald-500/35 text-emerald-300 hover:bg-emerald-500/30 disabled:opacity-50"
                        >
                          {t('complete_btn')}
                        </button>
                      </div>
                    )}
                  </div>

                  {!isClosed ? (
                    <div>
                      <textarea
                        rows={2}
                        value={draft}
                        onChange={(e) =>
                          setNotesDraft((prev) => ({ ...prev, [task.id]: e.target.value }))
                        }
                        placeholder={t('notes_placeholder')}
                        className="w-full bg-white/5 border border-white/10 rounded-xl px-3.5 py-2 text-white text-xs placeholder-slate-500 focus:outline-none focus:border-emerald-500/50 resize-none"
                      />
                    </div>
                  ) : (
                    task.notes && (
                      <div className="px-3.5 py-2 rounded-xl bg-white/[0.02] border border-white/5 text-xs text-slate-300">
                        {task.notes}
                      </div>
                    )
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
