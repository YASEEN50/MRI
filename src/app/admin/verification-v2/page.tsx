'use client'
import { Suspense, useState, useEffect, useCallback } from 'react'
import { useSession } from 'next-auth/react'
import { useRouter, useSearchParams } from 'next/navigation'
import Link from 'next/link'
import Navbar from '@/components/common/Navbar'
import { useAppLocale } from '@/hooks/useAppLocale'

interface SessionRow {
  sessionId: string
  doctorName: string
  specialization: string
  licenseNumber?: string
  city: string
  email: string
  currentState: string
  finalScore: number | null
  ocrConfidence: number | null
  faceMatchScore: number | null
  riskLevel: 'HIGH' | 'MEDIUM' | 'LOW' | null
  documentsCount: number
  fraudFlagsCount: number
  maxForensicsScore?: number
  hasLicense: boolean
  hasSelfie: boolean
  updatedAt: string
  assignedToId: string | null
  assigneeEmail: string | null
  internalNotesCount: number
}

const RISK_COLORS: Record<string, string> = {
  HIGH: '#ef4444',
  MEDIUM: '#f59e0b',
  LOW: '#10b981',
}

const FILTERS = [
  { key: 'PENDING_HUMAN', label: '⏳ قيد المراجعة البشرية' },
  { key: 'FACE_SUBMITTED', label: '🪪 وجه مُرسَل' },
  { key: 'FRAUD_CHECK', label: '🔬 فحص احتيال' },
  { key: 'CREDENTIALS_UPLOADED', label: '🎓 شهادات مرفوعة' },
  { key: 'LICENSE_UPLOADED', label: '📋 رخصة مرفوعة' },
  { key: 'APPROVED', label: '✅ مقبول' },
  { key: 'REJECTED', label: '❌ مرفوض' },
] as const

const ASSIGN_FILTERS = [
  { key: 'all', label: 'الكل' },
  { key: 'mine', label: '👤 مهامي' },
  { key: 'unassigned', label: '📥 غير مُسنَد' },
] as const

const RISK_FILTERS = [
  { key: '', label: 'كل المخاطر' },
  { key: 'HIGH', label: '🚨 عالي' },
  { key: 'MEDIUM', label: '⚠️ متوسط' },
  { key: 'LOW', label: '✅ منخفض' },
] as const

const VALID_STATUS = new Set(FILTERS.map((f) => f.key))

function VerificationV2Content() {
  const { data: session, status } = useSession()
  const router = useRouter()
  const searchParams = useSearchParams()
  const { dateLocale } = useAppLocale()
  const [authReady, setAuthReady] = useState(false)

  const statusFromUrl = searchParams.get('status') ?? 'PENDING_HUMAN'
  const initialFilter = VALID_STATUS.has(statusFromUrl as typeof FILTERS[number]['key'])
    ? statusFromUrl
    : 'PENDING_HUMAN'

  const [rows, setRows] = useState<SessionRow[]>([])
  const [loading, setLoading] = useState(true)
  const [filter, setFilter] = useState(initialFilter)
  const [assignFilter, setAssignFilter] = useState(() => searchParams.get('assign') ?? 'all')
  const [riskFilter, setRiskFilter] = useState(() => searchParams.get('risk') ?? '')
  const [search, setSearch] = useState('')
  const [total, setTotal] = useState(0)

  const syncUrl = useCallback((nextStatus: string, nextAssign: string, nextRisk: string) => {
    const params = new URLSearchParams()
    params.set('status', nextStatus)
    if (nextStatus === 'PENDING_HUMAN' && nextAssign !== 'all') params.set('assign', nextAssign)
    if (nextRisk) params.set('risk', nextRisk)
    router.replace(`/admin/verification-v2?${params.toString()}`, { scroll: false })
  }, [router])

  const selectFilter = useCallback((key: string) => {
    setFilter(key)
    const nextAssign = key === 'PENDING_HUMAN' ? assignFilter : 'all'
    if (key !== 'PENDING_HUMAN') setAssignFilter('all')
    syncUrl(key, nextAssign, riskFilter)
  }, [assignFilter, riskFilter, syncUrl])

  const selectAssignFilter = useCallback((key: string) => {
    setAssignFilter(key)
    syncUrl(filter, key, riskFilter)
  }, [filter, riskFilter, syncUrl])

  const selectRiskFilter = useCallback((key: string) => {
    setRiskFilter(key)
    syncUrl(filter, assignFilter, key)
  }, [filter, assignFilter, syncUrl])

  const loadData = useCallback(async () => {
    setLoading(true)
    try {
      const params = new URLSearchParams({
        status: filter,
        assign: filter === 'PENDING_HUMAN' ? assignFilter : 'all',
        limit: '50',
      })
      if (riskFilter) params.set('risk', riskFilter)
      if (search.trim()) params.set('q', search.trim())
      const res = await fetch(`/api/admin/verification-v2?${params.toString()}`)
      const data = await res.json()
      setRows(data.data ?? [])
      setTotal(data.meta?.total ?? 0)
    } catch {
      setRows([])
      setTotal(0)
    } finally {
      setLoading(false)
    }
  }, [filter, assignFilter, riskFilter, search])

  useEffect(() => {
    if (status === 'loading') return
    if (status === 'unauthenticated') { router.replace('/login'); return }
    const role = (session?.user as { role?: string })?.role
    if (role !== 'ADMIN' && role !== 'OWNER') { router.replace('/unauthorized'); return }
    setAuthReady(true)
  }, [status, session, router])

  useEffect(() => {
    if (!authReady || status !== 'authenticated') return
    const timer = setTimeout(() => { void loadData() }, 180)
    return () => clearTimeout(timer)
  }, [authReady, status, loadData])

  return (
    <div className="max-w-6xl mx-auto px-4 py-8">
      <div className="flex items-center justify-between mb-6 gap-3 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold text-white">مراجعة التحقق من الأطباء</h1>
          <p className="text-slate-400 text-sm mt-1">مركز التحقق v2 — OCR + مقارنة الوجه + فحص الاحتيال</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <Link href="/admin/verification-stats" className="px-3 py-1.5 rounded-lg text-xs bg-white/5 border border-white/10 text-slate-300 hover:text-white">
            📊 الإحصائيات
          </Link>
          <Link href="/admin/suspicious-documents" className="px-3 py-1.5 rounded-lg text-xs bg-red-500/10 border border-red-500/20 text-red-300 hover:bg-red-500/20">
            🔬 المستندات المشبوهة
          </Link>
          <Link href="/admin/fraud-events" className="px-3 py-1.5 rounded-lg text-xs bg-amber-500/10 border border-amber-500/20 text-amber-300 hover:bg-amber-500/20">
            🛡️ أحداث الاحتيال
          </Link>
          <span className="text-slate-400 text-sm px-2">{total} طلب</span>
        </div>
      </div>

      <div className="mb-4 -mx-1 px-1 overflow-x-auto overscroll-x-contain">
        <div className="flex gap-2 min-w-max pb-1">
          {FILTERS.map((f) => (
            <button key={f.key} type="button" onClick={() => selectFilter(f.key)}
              className="shrink-0 px-4 py-2 rounded-lg text-sm font-medium transition-all whitespace-nowrap"
              style={{
                background: filter === f.key ? 'rgba(59,130,246,0.2)' : 'rgba(255,255,255,0.04)',
                border: `1px solid ${filter === f.key ? 'rgba(59,130,246,0.4)' : 'rgba(255,255,255,0.08)'}`,
                color: filter === f.key ? '#60a5fa' : '#94a3b8',
              }}>
              {f.label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
        <div className="flex flex-wrap items-center gap-2">
          {filter === 'PENDING_HUMAN' && ASSIGN_FILTERS.map((f) => (
            <button key={f.key} type="button" onClick={() => selectAssignFilter(f.key)}
              className="px-3 py-1.5 rounded-lg text-xs font-medium transition-all"
              style={{
                background: assignFilter === f.key ? 'rgba(16,185,129,0.15)' : 'rgba(255,255,255,0.04)',
                border: `1px solid ${assignFilter === f.key ? 'rgba(16,185,129,0.35)' : 'rgba(255,255,255,0.08)'}`,
                color: assignFilter === f.key ? '#34d399' : '#94a3b8',
              }}>
              {f.label}
            </button>
          ))}
          {RISK_FILTERS.map((f) => (
            <button key={f.key || 'all-risk'} type="button" onClick={() => selectRiskFilter(f.key)}
              className="px-3 py-1.5 rounded-lg text-xs font-medium transition-all"
              style={{
                background: riskFilter === f.key ? 'rgba(139,92,246,0.18)' : 'rgba(255,255,255,0.04)',
                border: `1px solid ${riskFilter === f.key ? 'rgba(139,92,246,0.4)' : 'rgba(255,255,255,0.08)'}`,
                color: riskFilter === f.key ? '#c4b5fd' : '#94a3b8',
              }}>
              {f.label}
            </button>
          ))}
        </div>

        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="بحث بالاسم، رقم الرخصة، أو البريد..."
          className="w-full sm:w-64 bg-white/5 border border-white/10 rounded-xl px-3 py-1.5 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-blue-500/40"
        />
      </div>

      {loading ? (
        <div className="flex justify-center py-20">
          <div className="animate-spin w-8 h-8 border-2 border-blue-500 border-t-transparent rounded-full" />
        </div>
      ) : rows.length === 0 ? (
        <div className="text-center py-20 text-slate-500">
          <div className="text-4xl mb-3">📭</div>
          <p>لا توجد طلبات في هذه الفئة</p>
        </div>
      ) : (
        <div className="space-y-3">
          {rows.map((row) => (
            <Link key={row.sessionId} href={`/admin/verification-v2/${row.sessionId}`}
              className="block rounded-xl p-4 transition-all hover:border-blue-500/30"
              style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.07)' }}>
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-4 min-w-0">
                  <div className="w-12 h-12 rounded-xl flex flex-col items-center justify-center flex-shrink-0"
                    style={{
                      background: `${RISK_COLORS[row.riskLevel ?? 'HIGH']}15`,
                      border: `1px solid ${RISK_COLORS[row.riskLevel ?? 'HIGH']}30`,
                    }}>
                    <span className="text-lg font-bold" style={{ color: RISK_COLORS[row.riskLevel ?? 'HIGH'] }}>
                      {row.finalScore ?? '?'}
                    </span>
                    <span className="text-xs" style={{ color: RISK_COLORS[row.riskLevel ?? 'HIGH'] }}>
                      {row.riskLevel === 'HIGH' ? 'عالي' : row.riskLevel === 'MEDIUM' ? 'متوسط' : 'منخفض'}
                    </span>
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-white font-semibold">{row.doctorName || 'طبيب'}</span>
                      {row.licenseNumber && (
                        <span className="text-xs font-mono text-slate-400 bg-white/5 px-2 py-0.5 rounded">{row.licenseNumber}</span>
                      )}
                      {row.fraudFlagsCount > 0 && (
                        <span className="px-2 py-0.5 rounded text-xs font-medium bg-red-500/15 text-red-400 border border-red-500/20">
                          ⚠️ {row.fraudFlagsCount} احتيال
                        </span>
                      )}
                      {(row.maxForensicsScore ?? 0) >= 40 && (
                        <span className="px-2 py-0.5 rounded text-xs font-medium bg-orange-500/15 text-orange-300 border border-orange-500/20">
                          🔬 forensics {row.maxForensicsScore}
                        </span>
                      )}
                      {row.internalNotesCount > 0 && (
                        <span className="px-2 py-0.5 rounded text-xs font-medium bg-blue-500/10 text-blue-300 border border-blue-500/20">
                          💬 {row.internalNotesCount}
                        </span>
                      )}
                    </div>
                    <div className="text-slate-400 text-sm">{row.specialization} {row.city ? `· ${row.city}` : ''}</div>
                    <div className="text-slate-500 text-xs mt-0.5 truncate">{row.email}</div>
                    {row.assigneeEmail && <div className="text-emerald-400/80 text-xs mt-1">👤 {row.assigneeEmail}</div>}
                    {!row.assigneeEmail && filter === 'PENDING_HUMAN' && <div className="text-amber-400/70 text-xs mt-1">📥 غير مُسنَد</div>}
                  </div>
                </div>
                <div className="text-left space-y-1.5 shrink-0">
                  <div className="flex items-center gap-1.5 justify-end flex-wrap">
                    <span className={`text-xs px-2 py-0.5 rounded ${row.hasLicense ? 'text-accent bg-emerald-500/10' : 'text-red-400 bg-red-500/10'}`}>
                      {row.hasLicense ? '✅' : '❌'} رخصة {row.ocrConfidence != null ? `(${row.ocrConfidence}%)` : ''}
                    </span>
                    <span className={`text-xs px-2 py-0.5 rounded ${row.hasSelfie ? 'text-accent bg-emerald-500/10' : 'text-red-400 bg-red-500/10'}`}>
                      {row.hasSelfie ? '✅' : '❌'} وجه {row.faceMatchScore != null ? `(${row.faceMatchScore}%)` : ''}
                    </span>
                  </div>
                  <div className="text-slate-500 text-xs text-left">
                    {new Date(row.updatedAt).toLocaleDateString(dateLocale)}
                  </div>
                </div>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  )
}

export default function VerificationV2Page() {
  const { locale, dir } = useAppLocale()
  return (
    <div className="min-h-screen bg-background" dir={dir}>
      <Navbar locale={locale} />
      <Suspense fallback={
        <div className="flex justify-center py-20">
          <div className="animate-spin w-8 h-8 border-2 border-blue-500 border-t-transparent rounded-full" />
        </div>
      }>
        <VerificationV2Content />
      </Suspense>
    </div>
  )
}
