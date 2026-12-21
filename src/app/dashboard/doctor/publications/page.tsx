'use client'
// src/app/dashboard/doctor/publications/page.tsx
import { useState, useEffect, useCallback } from 'react'
import { useSession } from 'next-auth/react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import DoctorSubpageLayout from '@/components/doctor/DoctorSubpageLayout'
import { useAppLocale } from '@/hooks/useAppLocale'
import { DashboardIcon } from '@/components/dashboard/DashboardIcon'

interface Pub {
  id: string
  title: string
  type: string
  status: string
  viewCount: number
  likeCount: number
  publishedAt?: string
  createdAt: string
}

const TYPE_KEYS = ['ARTICLE', 'RESEARCH', 'CASE_STUDY', 'TIP', 'ANNOUNCEMENT'] as const

const STATUS_CLASSES: Record<string, string> = {
  DRAFT: 'bg-white/5 border-white/10 text-slate-400',
  PENDING_REVIEW: 'bg-amber-500/10 border-amber-500/20 text-amber-400',
  PUBLISHED: 'bg-emerald-500/10 border-emerald-500/20 text-emerald-400',
  REJECTED: 'bg-red-500/10 border-red-500/20 text-red-400',
  ARCHIVED: 'bg-white/5 border-white/10 text-slate-500',
}

export default function DoctorPublicationsPage() {
  const { data: session, status } = useSession()
  const { dir, dateLocale } = useAppLocale()
  const t = useTranslations('doctorPublications')
  const router = useRouter()
  const [pubs, setPubs] = useState<Pub[]>([])
  const [loading, setLoading] = useState(true)
  const [showNew, setShowNew] = useState(false)
  const [form, setForm] = useState({ title: '', summary: '', content: '', type: 'ARTICLE', tags: '', publish: true })
  const [saving, setSaving] = useState(false)
  const [msg, setMsg] = useState('')

  const fetchPubs = useCallback(async () => {
    try {
      const res = await fetch('/api/publications?mine=true&limit=50')
      const data = await res.json()
      setPubs(data.data ?? [])
    } catch {}
    finally { setLoading(false) }
  }, [])

  useEffect(() => {
    if (status === 'unauthenticated') { router.push('/login'); return }
    if (session && session.user.role !== 'DOCTOR') { router.push('/unauthorized'); return }
    void fetchPubs()
  }, [session, status, router, fetchPubs])

  async function handleCreate() {
    if (!form.title || !form.content) return
    setSaving(true)
    try {
      const res = await fetch('/api/publications', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...form,
          tags: form.tags.split(/[,،]/).map(tag => tag.trim()).filter(Boolean),
        }),
      })
      const data = await res.json()
      if (data.data?.id) {
        setShowNew(false)
        setForm({ title: '', summary: '', content: '', type: 'ARTICLE', tags: '', publish: true })
        const st = data.data.status
        setMsg(st === 'PENDING_REVIEW' ? t('sentForReview') : t('draftSaved'))
        fetchPubs()
        setTimeout(() => setMsg(''), 5000)
      }
    } catch {}
    finally { setSaving(false) }
  }

  async function togglePublish(id: string, currentStatus: string) {
    if (currentStatus === 'PENDING_REVIEW') return
    const publish = !['PUBLISHED'].includes(currentStatus)
    await fetch(`/api/publications/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ publish }),
    })
    fetchPubs()
  }

  async function deletePub(id: string) {
    if (!confirm(t('confirmDelete'))) return
    await fetch(`/api/publications/${id}`, { method: 'DELETE' })
    fetchPubs()
  }

  function actionLabel(pubStatus: string) {
    if (pubStatus === 'PUBLISHED') return t('actions.hide')
    if (pubStatus === 'PENDING_REVIEW') return t('actions.pending')
    if (pubStatus === 'REJECTED') return t('actions.resubmit')
    return t('actions.submit')
  }

  function typeLabel(type: string) {
    if (TYPE_KEYS.includes(type as (typeof TYPE_KEYS)[number])) {
      return t(`types.${type}`)
    }
    return type
  }

  function statusLabel(pubStatus: string) {
    if (pubStatus in STATUS_CLASSES) {
      return t(`statuses.${pubStatus}`)
    }
    return t('statuses.DRAFT')
  }

  return (
    <DoctorSubpageLayout title={t('title')} subtitle={t('subtitle', { count: pubs.length })}>
      <div className="flex justify-end mb-6">
        <button
          onClick={() => setShowNew(true)}
          className="px-4 py-2.5 bg-gradient-to-r from-emerald-500 to-teal-600 text-white text-sm font-medium rounded-xl transition-all hover:from-emerald-400"
        >
          {t('newBtn')}
        </button>
      </div>

      {msg && (
        <div className="mb-4 px-4 py-3 bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 text-sm rounded-xl">
          {msg}
        </div>
      )}

      <div className="mb-6 p-4 rounded-xl bg-blue-500/5 border border-blue-500/20">
        <p className="text-blue-400 text-sm">{t('reviewNotice')}</p>
      </div>

      {loading ? (
        <div className="flex justify-center py-20">
          <div className="animate-spin w-8 h-8 border-2 border-emerald-500 border-t-transparent rounded-full" />
        </div>
      ) : pubs.length === 0 ? (
        <div className="text-center py-20">
          <div className="mb-3 flex justify-center text-slate-400"><DashboardIcon name="edit" className="w-10 h-10" /></div>
          <p className="text-slate-400 mb-4">{t('emptyText')}</p>
          <button
            onClick={() => setShowNew(true)}
            className="px-5 py-2.5 bg-emerald-500 text-white rounded-xl text-sm"
          >
            {t('startWriting')}
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {pubs.map(pub => {
            const cls = STATUS_CLASSES[pub.status] ?? STATUS_CLASSES.DRAFT
            return (
              <div key={pub.id} className="bg-white/[0.03] border border-white/[0.08] rounded-2xl p-5 flex items-center gap-4">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 mb-1">
                    <span className={`text-xs px-2 py-0.5 rounded-full border ${cls}`}>{statusLabel(pub.status)}</span>
                    <span className="text-slate-500 text-xs">{typeLabel(pub.type)}</span>
                  </div>
                  <h3 className="text-white font-medium text-sm truncate">{pub.title}</h3>
                  <div className="flex items-center gap-3 mt-1 text-slate-500 text-xs">
                    <span className="inline-flex items-center gap-1"><DashboardIcon name="eye" className="w-3.5 h-3.5" /> {pub.viewCount}</span>
                    <span className="inline-flex items-center gap-1"><DashboardIcon name="heart" className="w-3.5 h-3.5 text-rose-400" /> {pub.likeCount}</span>
                    <span>{new Date(pub.createdAt).toLocaleDateString(dateLocale)}</span>
                  </div>
                </div>
                <div className="flex items-center gap-2 flex-shrink-0">
                  {pub.status === 'PUBLISHED' && (
                    <Link
                      href={`/publications/${pub.id}`}
                      target="_blank"
                      className="p-2 text-slate-400 hover:text-white transition-colors text-sm"
                    >
                      <DashboardIcon name="eye" className="w-4 h-4" />
                    </Link>
                  )}
                  <button
                    onClick={() => togglePublish(pub.id, pub.status)}
                    disabled={pub.status === 'PENDING_REVIEW'}
                    className={`px-3 py-1.5 rounded-lg text-xs border transition-all disabled:opacity-60 disabled:cursor-not-allowed
                      ${pub.status === 'PUBLISHED'
                        ? 'bg-white/5 border-white/10 text-slate-400 hover:bg-white/10'
                        : pub.status === 'PENDING_REVIEW'
                          ? 'bg-amber-500/10 border-amber-500/20 text-amber-400'
                          : 'bg-emerald-500/20 border-emerald-500/30 text-emerald-400 hover:bg-emerald-500/30'}`}
                  >
                    {actionLabel(pub.status)}
                  </button>
                  <button
                    onClick={() => deletePub(pub.id)}
                    className="p-1.5 text-red-400/50 hover:text-red-400 transition-colors text-sm"
                  >
                    <DashboardIcon name="trash" className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {showNew && (
        <div className="fixed inset-0 bg-black/70 flex items-start justify-center z-50 overflow-y-auto py-8 px-4">
          <div className="bg-slate-900 border border-white/[0.08] rounded-2xl p-6 w-full max-w-2xl" dir={dir}>
            <h3 className="text-white font-bold text-lg mb-5">{t('modalTitle')}</h3>
            <div className="space-y-4">
              <div>
                <label className="text-slate-300 text-sm mb-2 block">{t('fieldType')}</label>
                <select
                  value={form.type}
                  onChange={e => setForm(p => ({ ...p, type: e.target.value }))}
                  className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white text-sm focus:outline-none"
                >
                  {TYPE_KEYS.map(v => (
                    <option key={v} value={v} className="bg-slate-900">
                      {t(`types.${v}`)}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-slate-300 text-sm mb-2 block">{t('fieldTitle')}</label>
                <input
                  value={form.title}
                  onChange={e => setForm(p => ({ ...p, title: e.target.value }))}
                  placeholder={t('titlePlaceholder')}
                  className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white text-sm focus:outline-none focus:border-emerald-500/50"
                />
              </div>
              <div>
                <label className="text-slate-300 text-sm mb-2 block">{t('fieldSummary')}</label>
                <textarea
                  value={form.summary}
                  onChange={e => setForm(p => ({ ...p, summary: e.target.value }))}
                  rows={2}
                  placeholder={t('summaryPlaceholder')}
                  className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white text-sm focus:outline-none focus:border-emerald-500/50 resize-none"
                />
              </div>
              <div>
                <label className="text-slate-300 text-sm mb-2 block">{t('fieldContent')}</label>
                <textarea
                  value={form.content}
                  onChange={e => setForm(p => ({ ...p, content: e.target.value }))}
                  rows={8}
                  placeholder={t('contentPlaceholder')}
                  className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white text-sm focus:outline-none focus:border-emerald-500/50 resize-none"
                />
              </div>
              <div>
                <label className="text-slate-300 text-sm mb-2 block">{t('fieldTags')}</label>
                <input
                  value={form.tags}
                  onChange={e => setForm(p => ({ ...p, tags: e.target.value }))}
                  placeholder={t('tagsPlaceholder')}
                  className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white text-sm focus:outline-none focus:border-emerald-500/50"
                />
              </div>
              <label className="flex items-center gap-3 cursor-pointer">
                <div
                  onClick={() => setForm(p => ({ ...p, publish: !p.publish }))}
                  className={`w-10 h-5 rounded-full transition-all relative ${form.publish ? 'bg-emerald-500' : 'bg-white/20'}`}
                >
                  <div className={`absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-all ${form.publish ? 'end-0.5' : 'start-0.5'}`} />
                </div>
                <span className="text-slate-300 text-sm">{t('submitToggleLabel')}</span>
              </label>
            </div>
            <div className="flex gap-3 mt-6">
              <button
                onClick={handleCreate}
                disabled={saving || !form.title || form.content.length < 50}
                className="flex-1 py-3 bg-gradient-to-r from-emerald-500 to-teal-600 disabled:opacity-50 text-white font-semibold rounded-xl text-sm transition-all"
              >
                {saving ? t('saving') : form.publish ? t('saveSubmit') : t('saveDraft')}
              </button>
              <button
                onClick={() => setShowNew(false)}
                className="flex-1 py-3 bg-white/5 border border-white/10 text-slate-300 rounded-xl text-sm"
              >
                {t('cancel')}
              </button>
            </div>
          </div>
        </div>
      )}
    </DoctorSubpageLayout>
  )
}
