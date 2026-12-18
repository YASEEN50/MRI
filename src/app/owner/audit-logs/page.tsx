'use client'
import { useState, useEffect, useCallback } from 'react'
import { useSession } from 'next-auth/react'
import { useRouter } from 'next/navigation'
import OwnerSubpageLayout from '@/components/owner/OwnerSubpageLayout'
import { useTranslations } from 'next-intl'
import { useAppLocale } from '@/hooks/useAppLocale'

interface AuditEntry {
  id: string; source: 'activity' | 'audit'; action: string; targetType: string; targetId: string | null
  actorId: string; actorRole: string; actorLabel: string; details: unknown; ipAddress: string | null; createdAt: string
}

export default function OwnerAuditLogsPage() {
  const { data: session, status } = useSession()
  const router = useRouter()
  const t = useTranslations('ownerAuditLogs')
  const { dateLocale } = useAppLocale()
  const [rows, setRows] = useState<AuditEntry[]>([])
  const [source, setSource] = useState<'all' | 'activity' | 'audit'>('all')
  const [q, setQ] = useState('')
  const [loading, setLoading] = useState(true)
  const [expandedId, setExpandedId] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const params = new URLSearchParams({ source, limit: '80' })
      if (q.trim()) params.set('q', q.trim())
      const res = await fetch(`/api/owner/audit-logs?${params.toString()}`)
      const json = await res.json()
      setRows(json.data ?? [])
    } catch {} finally { setLoading(false) }
  }, [source, q])

  useEffect(() => {
    if (status === 'unauthenticated') router.push('/login')
    if (status === 'authenticated' && session?.user?.role !== 'OWNER') router.push('/unauthorized')
  }, [status, session, router])

  useEffect(() => {
    if (status === 'authenticated' && session?.user?.role === 'OWNER') void load()
  }, [status, session, load])

  return (
    <OwnerSubpageLayout title={t('title')} subtitle={t('subtitle')} maxWidth="7xl">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
        <div className="flex gap-2">
          {[{ id: 'all', label: t('filterAll') }, { id: 'activity', label: t('filterActivity') }, { id: 'audit', label: t('filterAudit') }].map((opt) => (
            <button key={opt.id} type="button" onClick={() => setSource(opt.id as 'all' | 'activity' | 'audit')}
              className={`px-3.5 py-2 rounded-xl text-xs font-medium border transition-all ${source === opt.id ? 'bg-emerald-500/20 border-emerald-500/35 text-emerald-300' : 'bg-white/5 border-white/10 text-slate-400 hover:text-white'}`}>
              {opt.label}
            </button>
          ))}
        </div>
        <div className="flex gap-2">
          <input value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void load()}
            placeholder={t('searchPlaceholder')} className="bg-white/5 border border-white/10 rounded-xl px-3.5 py-2 text-white text-xs sm:text-sm min-w-[220px]" />
          <button type="button" onClick={() => void load()} className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs sm:text-sm">{t('searchBtn')}</button>
        </div>
      </div>

      {loading ? (
        <div className="flex justify-center py-20"><div className="animate-spin w-8 h-8 border-2 border-emerald-500 border-t-transparent rounded-full" /></div>
      ) : rows.length === 0 ? (
        <div className="text-center py-16 rounded-2xl mpi-card text-slate-400 text-sm">{t('empty')}</div>
      ) : (
        <div className="space-y-2.5">
          {rows.map((r) => {
            const expanded = expandedId === r.id
            return (
              <div key={r.id} className="rounded-2xl p-4 mpi-card">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs px-2 py-0.5 rounded-full bg-indigo-500/15 border border-indigo-500/30 text-indigo-300 font-mono">{r.action}</span>
                    <span className="text-xs px-2 py-0.5 rounded-full bg-white/5 border border-white/10 text-slate-300">{r.actorRole}</span>
                    <span className="text-white text-sm font-medium">{r.actorLabel}</span>
                    <span className="text-slate-500 text-xs">→ {r.targetType}{r.targetId ? ` (${r.targetId.slice(0, 8)}...)` : ''}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-slate-500 text-xs">{new Date(r.createdAt).toLocaleString(dateLocale)}</span>
                    <button type="button" onClick={() => setExpandedId(expanded ? null : r.id)} className="text-xs px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-slate-300">
                      {expanded ? t('hide') : t('details')}
                    </button>
                  </div>
                </div>
                {expanded && (
                  <pre className="mt-3 p-3 rounded-xl bg-black/40 border border-white/10 text-xs text-slate-300 overflow-x-auto" dir="ltr">
                    {JSON.stringify({ targetId: r.targetId, ipAddress: r.ipAddress, details: r.details }, null, 2)}
                  </pre>
                )}
              </div>
            )
          })}
        </div>
      )}
    </OwnerSubpageLayout>
  )
}
