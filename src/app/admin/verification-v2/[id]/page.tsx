'use client'
// src/app/admin/verification-v2/[id]/page.tsx
// صفحة مراجعة طلب التحقق الواحد — v2

import { useState, useEffect, useCallback } from 'react'
import { useSession }  from 'next-auth/react'
import { useRouter, useParams } from 'next/navigation'
import Link from 'next/link'
import Navbar from '@/components/common/Navbar'
import AdminDocumentModal from '@/components/admin/AdminDocumentModal'
import { useTranslations } from 'next-intl'
import { useAppLocale } from '@/hooks/useAppLocale'
import { DashboardIcon, type DashboardIconName } from '@/components/dashboard/DashboardIcon'

const RISK_COLORS: Record<string, string> = {
  HIGH: '#ef4444', MEDIUM: '#f59e0b', LOW: '#10b981',
}
const DOC_ICONS: Record<string, DashboardIconName> = {
  CREDENTIAL:  'cap',
  LICENSE:     'clipboard',
  DATAFLOW:    'chart',
  ID_DOCUMENT: 'idCard',
  SELFIE:      'scan',
}
const DOC_KEYS = new Set(['CREDENTIAL', 'LICENSE', 'DATAFLOW', 'ID_DOCUMENT', 'SELFIE'])
const DEGREE_KEYS = new Set(['BACHELOR', 'MASTER', 'FELLOWSHIP'])

function forensicsColor(score: number): string {
  if (score >= 70) return '#ef4444'
  if (score >= 50) return '#f97316'
  if (score >= 40) return '#f59e0b'
  return '#64748b'
}

export default function VerificationDetailPage() {
  const { data: authSession, status } = useSession()
  const router = useRouter()
  const params = useParams()
  const sessionId = params.id as string
  const { locale, dir, dateLocale } = useAppLocale()
  const t = useTranslations('adminVerificationV2Detail')
  const [rechecking, setRechecking] = useState(false)
  const [showRawOcr, setShowRawOcr] = useState(false)

  const [data,    setData]    = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [notes,   setNotes]   = useState('')
  const [internalNotes, setInternalNotes] = useState<any[]>([])
  const [internalDraft, setInternalDraft] = useState('')
  const [reviewers, setReviewers] = useState<{ id: string; name: string; email: string | null }[]>([])
  const [assigning, setAssigning] = useState(false)
  const [noteSaving, setNoteSaving] = useState(false)
  const [licenseCheck, setLicenseCheck] = useState<{ message: string; status: string } | null>(null)
  const [licenseChecking, setLicenseChecking] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [result,  setResult]  = useState<{type:'success'|'error', msg:string} | null>(null)
  const [preview, setPreview] = useState<{ url: string; mimeType?: string; label: string } | null>(null)
  const [authReady, setAuthReady] = useState(false)

  const loadNotes = useCallback(async () => {
    try {
      const res = await fetch(`/api/admin/review-v2/notes?sessionId=${sessionId}`)
      const d   = await res.json()
      setInternalNotes(d.data?.notes ?? [])
    } catch {}
  }, [sessionId])

  const loadReviewers = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/reviewers')
      const d   = await res.json()
      setReviewers(d.data ?? [])
    } catch {}
  }, [])

  const loadData = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch(`/api/admin/review-v2?sessionId=${sessionId}`)
      const d   = await res.json()
      setData(d.data)
      void loadNotes()
      void loadReviewers()
    } catch {}
    finally { setLoading(false) }
  }, [sessionId, loadNotes, loadReviewers])

  useEffect(() => {
    if (status === 'loading') return
    if (status === 'unauthenticated') {
      router.replace('/login')
      return
    }
    const role = (authSession?.user as { role?: string })?.role
    if (role !== 'ADMIN' && role !== 'OWNER') {
      router.replace('/unauthorized')
      return
    }
    setAuthReady(true)
  }, [status, authSession, router])

  useEffect(() => {
    if (!authReady || status !== 'authenticated') return
    void loadData()
  }, [authReady, status, loadData])

  async function decide(decision: 'APPROVE' | 'REJECT') {
    if (decision === 'REJECT' && !notes.trim()) {
      setResult({ type: 'error', msg: t('rejectReasonRequired') }); return
    }
    setSubmitting(true); setResult(null)
    try {
      const res  = await fetch('/api/admin/review-v2', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId, decision, notes: notes.trim() || undefined }),
      })
      const d = await res.json()
      if (!res.ok || d.success === false || d.data?.error || d.error) {
        setResult({ type: 'error', msg: d.error?.message ?? d.data?.message ?? t('genericError') })
      } else {
        setResult({ type: 'success', msg: d.data?.message ?? t('decisionSuccess') })
        setTimeout(() => router.push('/admin/verification-v2'), 2000)
      }
    } catch { setResult({ type: 'error', msg: t('connectionError') }) }
    finally { setSubmitting(false) }
  }

  async function addInternalNote() {
    if (!internalDraft.trim()) return
    setNoteSaving(true)
    try {
      const res = await fetch('/api/admin/review-v2/notes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId, body: internalDraft.trim() }),
      })
      const d = await res.json()
      if (d.data?.note) {
        setInternalNotes((prev) => [...prev, d.data.note])
        setInternalDraft('')
      }
    } catch {}
    finally { setNoteSaving(false) }
  }

  async function reassign(assignedToId: string | null) {
    setAssigning(true)
    try {
      const res = await fetch('/api/admin/review-v2', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId, assignedToId }),
      })
      const d = await res.json()
      if (res.ok && d.success !== false && !d.data?.error) await loadData()
      else setResult({ type: 'error', msg: d.error?.message ?? d.data?.message ?? t('assignFailed') })
    } catch { setResult({ type: 'error', msg: t('assignError') }) }
    finally { setAssigning(false) }
  }

  async function handleRecheck() {
    setRechecking(true); setResult(null)
    try {
      const res = await fetch('/api/admin/verification-v2/recheck', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId }),
      })
      const d = await res.json()
      if (!res.ok || d.success === false || d.data?.error) { setResult({ type: 'error', msg: d.error?.message ?? d.data?.message ?? t('recheckFailed') }); return }
      const warns = (d.data?.warnings ?? []) as string[]
      setResult({
        type: 'success',
        msg: warns.length > 0 ? `${d.data?.message} (${warns.join(' · ')})` : (d.data?.message ?? t('recheckUpdated')),
      })
      await loadData()
    } catch {
      setResult({ type: 'error', msg: t('recheckFailed') })
    } finally { setRechecking(false) }
  }

  async function checkLicense() {
    if (!data?.doctor?.licenseNumber) return
    setLicenseChecking(true)
    setLicenseCheck(null)
    try {
      const params = new URLSearchParams({
        licenseNumber: data.doctor.licenseNumber,
        ...(data.doctor.name && { holderName: data.doctor.name }),
      })
      const res = await fetch(`/api/admin/license-verify?${params}`)
      const d   = await res.json()
      if (d.data?.result) setLicenseCheck(d.data.result)
    } catch {}
    finally { setLicenseChecking(false) }
  }

  const canDecide = data?.currentState === 'PENDING_HUMAN' || data?.currentState === 'ADMIN_REVIEW'

  return (
    <div className="min-h-screen bg-background" dir={dir}>
      <Navbar locale={locale} />
      <div className="max-w-4xl mx-auto px-4 py-8 space-y-6">

        {/* Header — رجوع دائماً متاح */}
        <div className="flex items-center justify-between gap-3 mt-2 flex-wrap">
          <div className="flex items-center gap-3 min-w-0">
            <Link
              href="/admin/verification-v2"
              className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm text-slate-300 bg-white/5 border border-white/10 hover:bg-white/10 hover:text-white transition-all">
              {dir === 'rtl' ? '→' : '←'} {t('backToList')}
            </Link>
            <h1 className="text-xl font-bold text-white truncate">{t('title')}</h1>
            <span className="text-slate-500 text-sm font-mono shrink-0">{sessionId.slice(0, 8)}...</span>
          </div>
          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            <button
              type="button"
              onClick={() => void handleRecheck()}
              disabled={rechecking || loading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm text-cyan-300 bg-cyan-500/10 border border-cyan-500/25 hover:bg-cyan-500/20 disabled:opacity-50 transition-all">
              {rechecking ? t('recheckingBtn') : t('recheckBtn')}
            </button>
            <a
            href={`/api/admin/review-v2/report?sessionId=${sessionId}`}
            target="_blank"
            rel="noopener noreferrer"
            className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm text-amber-300 bg-amber-500/10 border border-amber-500/25 hover:bg-amber-500/20 transition-all">
            {t('pdfReportBtn')}
          </a>
          </div>
        </div>

        {(status === 'loading' || loading) && (
          <div className="flex justify-center py-24">
            <div className="animate-spin w-8 h-8 border-2 border-blue-500 border-t-transparent rounded-full" />
          </div>
        )}

        {!loading && status === 'authenticated' && !data && (
          <div className="text-center py-24">
            <div className="mb-3 flex justify-center text-slate-400"><DashboardIcon name="search" className="w-10 h-10" /></div>
            <p className="text-slate-400">{t('sessionNotFound')}</p>
            <Link href="/admin/verification-v2" className="inline-block mt-4 text-blue-400 text-sm hover:underline">
              {dir === 'rtl' ? '→' : '←'} {t('returnToList')}
            </Link>
          </div>
        )}

        {!loading && data && (
          <>

        {/* Assignment */}
        {canDecide && (
          <div className="rounded-2xl p-5" style={{background:'rgba(16,185,129,0.04)',border:'1px solid rgba(16,185,129,0.15)'}}>
            <h2 className="text-emerald-300 font-semibold mb-3">{t('assignTitle')}</h2>
            <div className="flex flex-wrap items-center gap-3 text-sm">
              {data.assignment ? (
                <span className="text-slate-300">
                  {t('assignedTo')} <span className="text-emerald-400">{data.assignment.name}</span>
                </span>
              ) : (
                <span className="text-amber-400">{t('unassignedNotice')}</span>
              )}
              {reviewers.length > 0 && (
                <select
                  disabled={assigning}
                  defaultValue=""
                  onChange={(e) => {
                    const v = e.target.value
                    if (v === '__clear__') void reassign(null)
                    else if (v) void reassign(v)
                    e.target.value = ''
                  }}
                  className="bg-white/5 border border-white/10 rounded-lg px-3 py-1.5 text-slate-300 text-xs">
                  <option value="">{t('reassignPlaceholder')}</option>
                  <option value="__clear__">{t('clearAssignment')}</option>
                  {reviewers.map((r) => (
                    <option key={r.id} value={r.id}>{r.name}</option>
                  ))}
                </select>
              )}
            </div>
          </div>
        )}

        {/* Internal Notes — admin only */}
        <div className="rounded-2xl p-5" style={{background:'rgba(59,130,246,0.04)',border:'1px solid rgba(59,130,246,0.15)'}}>
          <h2 className="text-blue-300 font-semibold mb-2">{t('internalNotesTitle')}</h2>
          <p className="text-slate-500 text-xs mb-4">{t('internalNotesHint')}</p>
          {internalNotes.length === 0 ? (
            <p className="text-slate-600 text-sm mb-4">{t('noInternalNotes')}</p>
          ) : (
            <div className="space-y-3 mb-4 max-h-48 overflow-y-auto">
              {internalNotes.map((n) => (
                <div key={n.id} className="rounded-xl p-3 bg-white/[0.03] border border-white/[0.06]">
                  <div className="flex justify-between text-xs text-slate-500 mb-1">
                    <span>{n.authorName}</span>
                    <span>{new Date(n.createdAt).toLocaleString(dateLocale)}</span>
                  </div>
                  <p className="text-slate-300 text-sm whitespace-pre-wrap">{n.body}</p>
                </div>
              ))}
            </div>
          )}
          <div className="flex gap-2">
            <textarea
              value={internalDraft}
              onChange={(e) => setInternalDraft(e.target.value)}
              rows={2}
              placeholder={t('internalNotePlaceholder')}
              className="flex-1 bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-white text-sm resize-none focus:outline-none focus:border-blue-500/40"
            />
            <button
              type="button"
              onClick={() => void addInternalNote()}
              disabled={noteSaving || !internalDraft.trim()}
              className="self-end px-4 py-2 rounded-xl text-sm text-blue-300 border border-blue-500/30 bg-blue-500/10 hover:bg-blue-500/20 disabled:opacity-50">
              {noteSaving ? '...' : t('addNoteBtn')}
            </button>
          </div>
        </div>

        {/* Doctor Info */}
        <div className="rounded-2xl p-5" style={{background:'rgba(255,255,255,0.03)',border:'1px solid rgba(255,255,255,0.08)'}}>
          <h2 className="text-white font-semibold mb-4">{t('doctorInfoTitle')}</h2>
          <div className="grid grid-cols-2 gap-3 text-sm">
            {[
              { key: 'name',           label: t('docInfoName'),           value: data.doctor?.name },
              { key: 'specialization', label: t('docInfoSpecialization'), value: data.doctor?.specialization },
              { key: 'licenseNumber',  label: t('docInfoLicense'),        value: data.doctor?.licenseNumber },
              { key: 'city',           label: t('docInfoCity'),           value: data.doctor?.city },
              { key: 'email',          label: t('docInfoEmail'),          value: data.doctor?.email },
              { key: 'memberSince',    label: t('docInfoMemberSince'),    value: data.doctor?.memberSince ? new Date(data.doctor.memberSince).toLocaleDateString(dateLocale) : '-' },
            ].map((item) => (
              <div key={item.key}>
                <span className="text-slate-500">{item.label}: </span>
                {item.key === 'name' && data.doctor?.id ? (
                  <Link href={`/admin/doctors/${data.doctor.id}/verify`}
                    className="text-accent hover:underline">
                    {item.value ?? '-'}
                  </Link>
                ) : (
                  <span className="text-slate-200">{item.value ?? '-'}</span>
                )}
              </div>
            ))}
          </div>
          {data.doctor?.licenseNumber && (
            <div className="mt-4 pt-4 border-t border-white/5">
              <button
                type="button"
                onClick={() => void checkLicense()}
                disabled={licenseChecking}
                className="px-3 py-1.5 rounded-lg text-xs text-violet-300 border border-violet-500/30 bg-violet-500/10 hover:bg-violet-500/20 disabled:opacity-50">
                {licenseChecking ? t('checkingLicense') : t('checkLicenseBtn')}
              </button>
              {licenseCheck && (
                <p className={`text-xs mt-2 ${licenseCheck.status === 'verified' ? 'text-emerald-400' : 'text-amber-400'}`}>
                  {licenseCheck.message}
                </p>
              )}
            </div>
          )}
        </div>

        {/* Provider Status + OCR Extraction Comparison */}
        {data.providerStatus && (
          <div className="flex flex-wrap gap-2 text-xs">
            <span className={`px-2.5 py-1 rounded-lg border ${data.providerStatus.visionConfigured ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-300' : 'bg-amber-500/10 border-amber-500/25 text-amber-300'}`}>
              {data.providerStatus.visionConfigured ? t('visionOn') : t('visionOff')}
            </span>
            <span className={`px-2.5 py-1 rounded-lg border ${data.providerStatus.deepFaceConfigured ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-300' : 'bg-amber-500/10 border-amber-500/25 text-amber-300'}`}>
              {data.providerStatus.deepFaceConfigured ? t('deepFaceOn') : t('deepFaceOff')}
            </span>
            <span className={`px-2.5 py-1 rounded-lg border ${data.providerStatus.saudiLicenseApiConfigured ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-300' : 'bg-slate-500/10 border-slate-500/25 text-slate-400'}`}>
              {data.providerStatus.saudiLicenseApiConfigured ? t('saudiApiOn') : t('saudiApiOff')}
            </span>
          </div>
        )}

        <div className="rounded-2xl p-5" style={{background:'rgba(255,255,255,0.03)',border:'1px solid rgba(255,255,255,0.08)'}}>
          <div className="flex items-center justify-between gap-2 mb-3 flex-wrap">
            <h2 className="text-white font-semibold">{t('ocrTitle')}</h2>
            {data.ocrExtraction?.confidenceScore != null && (
              <span className="text-xs px-2.5 py-1 rounded-lg bg-blue-500/10 border border-blue-500/25 text-blue-300">
                {t('ocrConfidenceBadge', { score: data.ocrExtraction.confidenceScore })}
              </span>
            )}
          </div>
          {data.ocrExtraction ? (
            <div className="space-y-3 text-sm">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="rounded-xl p-3 bg-white/[0.02] border border-white/[0.06]">
                  <p className="text-slate-500 text-xs mb-1">{t('ocrNameComparison')}</p>
                  <p className="text-slate-200 font-medium">{data.ocrExtraction.extractedName ?? t('notExtracted')}</p>
                  <div className="flex items-center gap-2 mt-1 text-xs">
                    <span className="text-slate-400">{t('registeredPrefix', { value: data.doctor?.name ?? '-' })}</span>
                    {data.ocrExtraction.nameMatchStatus && (
                      <span className={`px-2 py-0.5 rounded ${
                        data.ocrExtraction.nameMatchStatus === 'MATCHED' ? 'bg-emerald-500/15 text-emerald-300'
                          : data.ocrExtraction.nameMatchStatus === 'PARTIAL' ? 'bg-amber-500/15 text-amber-300'
                            : 'bg-red-500/15 text-red-300'
                      }`}>
                        {data.ocrExtraction.nameMatchStatus} ({data.ocrExtraction.nameMatchScore ?? 0}%)
                      </span>
                    )}
                  </div>
                </div>
                <div className="rounded-xl p-3 bg-white/[0.02] border border-white/[0.06]">
                  <p className="text-slate-500 text-xs mb-1">{t('ocrLicenseComparison')}</p>
                  <p className="text-slate-200 font-mono font-medium">{data.ocrExtraction.licenseNumber ?? t('notExtracted')}</p>
                  <div className="flex items-center gap-2 mt-1 text-xs">
                    <span className="text-slate-400 font-mono">{t('registeredPrefix', { value: data.doctor?.licenseNumber ?? '-' })}</span>
                    <span className={`px-2 py-0.5 rounded ${
                      data.ocrExtraction.licenseMatch === 'MATCH' ? 'bg-emerald-500/15 text-emerald-300'
                        : data.ocrExtraction.licenseMatch === 'MISMATCH' ? 'bg-red-500/15 text-red-300'
                          : 'bg-slate-500/15 text-slate-400'
                    }`}>
                      {data.ocrExtraction.licenseMatch === 'MATCH' ? t('licenseMatch') : data.ocrExtraction.licenseMatch === 'MISMATCH' ? t('licenseMismatch') : t('licenseUncertain')}
                    </span>
                  </div>
                </div>
                <div className="rounded-xl p-3 bg-white/[0.02] border border-white/[0.06]">
                  <p className="text-slate-500 text-xs mb-1">{t('ocrSpecialty')}</p>
                  <p className="text-slate-200">{data.ocrExtraction.specialty ?? t('unspecified')}</p>
                </div>
                <div className="rounded-xl p-3 bg-white/[0.02] border border-white/[0.06]">
                  <p className="text-slate-500 text-xs mb-1">{t('ocrExpiry')}</p>
                  <p className="text-slate-200">
                    {data.ocrExtraction.expiryDate ? new Date(data.ocrExtraction.expiryDate).toLocaleDateString(dateLocale) : t('unspecified')}
                  </p>
                </div>
              </div>
              {data.ocrExtraction.rawText && (
                <div>
                  <button type="button" onClick={() => setShowRawOcr((v) => !v)}
                    className="text-xs text-blue-400 hover:underline">
                    {showRawOcr ? t('hideRawOcr') : t('showRawOcr')}
                  </button>
                  {showRawOcr && (
                    <pre className="mt-2 p-3 rounded-xl bg-black/30 border border-white/10 text-xs text-slate-300 whitespace-pre-wrap max-h-48 overflow-y-auto">
                      {data.ocrExtraction.rawText}
                    </pre>
                  )}
                </div>
              )}
            </div>
          ) : (
            <p className="text-slate-400 text-xs">
              {t('noOcrResults')}
            </p>
          )}
        </div>

        {/* Score */}
        {data.score && (
          <div className="rounded-2xl p-5" style={{background:'rgba(255,255,255,0.03)',border:'1px solid rgba(255,255,255,0.08)'}}>
            <h2 className="text-white font-semibold mb-4">{t('riskScoreTitle')}</h2>
            <div className="flex items-center gap-4 mb-4">
              <div className="w-16 h-16 rounded-2xl flex flex-col items-center justify-center"
                style={{background:`${RISK_COLORS[data.score.riskLevel]}15`,border:`2px solid ${RISK_COLORS[data.score.riskLevel]}40`}}>
                <span className="text-2xl font-bold" style={{color:RISK_COLORS[data.score.riskLevel]}}>
                  {data.score.finalScore}
                </span>
                <span className="text-xs" style={{color:RISK_COLORS[data.score.riskLevel]}}>
                  {data.score.riskLevel === 'HIGH' ? t('riskHigh') : data.score.riskLevel === 'MEDIUM' ? t('riskMedium') : t('riskLow')}
                </span>
              </div>
              <div className="flex-1 grid grid-cols-2 gap-2 text-sm">
                {[
                  [t('scoreOcr'),   data.score.ocrConfidence],
                  [t('scoreFace'),  data.score.faceMatchScore],
                  [t('scoreFraud'), data.score.fraudRiskScore],
                ].map(([label, val]) => (
                  <div key={String(label)} className="flex justify-between items-center">
                    <span className="text-slate-400">{label}</span>
                    <div className="flex items-center gap-2">
                      <div className="w-20 h-1.5 rounded-full bg-white/10 overflow-hidden">
                        <div className="h-full rounded-full bg-blue-500" style={{width:`${val}%`}} />
                      </div>
                      <span className="text-slate-300 text-xs w-8 text-end">{val}%</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Face Verification */}
        {data.faceVerification && (
          <div className="rounded-2xl p-5" style={{background:'rgba(255,255,255,0.03)',border:'1px solid rgba(255,255,255,0.08)'}}>
            <h2 className="text-white font-semibold mb-3">{t('faceTitle')}</h2>
            <div className="grid grid-cols-3 gap-3 text-sm">
              <div className="rounded-xl p-3 text-center" style={{background:'rgba(59,130,246,0.08)',border:'1px solid rgba(59,130,246,0.15)'}}>
                <div className="text-2xl font-bold text-blue-400">{data.faceVerification.matchScore}%</div>
                <div className="text-slate-400 text-xs mt-1">{t('matchScoreLabel')}</div>
              </div>
              <div className="rounded-xl p-3 text-center" style={{background:'rgba(99,102,241,0.08)',border:'1px solid rgba(99,102,241,0.15)'}}>
                <div className="text-lg font-bold text-indigo-400">{data.faceVerification.confidence}</div>
                <div className="text-slate-400 text-xs mt-1">{t('confidenceLevelLabel')}</div>
              </div>
              <div className="rounded-xl p-3 text-center" style={{background:'rgba(16,185,129,0.08)',border:'1px solid rgba(16,185,129,0.15)'}}>
                <div className="text-lg font-bold" style={{color: data.faceVerification.facesDetected ? '#10b981' : '#ef4444'}}>
                  {data.faceVerification.facesDetected ? t('faceDetectedYes') : t('faceDetectedNo')}
                </div>
                <div className="text-slate-400 text-xs mt-1">{t('faceDetectionLabel')}</div>
              </div>
            </div>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
              <p className="text-slate-500 text-xs">{t('serviceUsedPrefix', { service: data.faceVerification.serviceUsed })}</p>
              <div className="flex gap-2">
                {data.documents?.find((d: any) => d.docType === 'SELFIE')?.url && (
                  <button type="button" onClick={() => {
                    const doc = data.documents.find((d: any) => d.docType === 'SELFIE')
                    if (doc) setPreview({ url: doc.url, mimeType: doc.mimeType, label: t('docLabels.SELFIE') })
                  }} className="px-2.5 py-1 rounded-lg text-xs bg-blue-500/10 border border-blue-500/25 text-blue-300 hover:bg-blue-500/20">
                    {t('viewSelfieBtn')}
                  </button>
                )}
                {data.documents?.find((d: any) => d.docType === 'ID_DOCUMENT')?.url && (
                  <button type="button" onClick={() => {
                    const doc = data.documents.find((d: any) => d.docType === 'ID_DOCUMENT')
                    if (doc) setPreview({ url: doc.url, mimeType: doc.mimeType, label: t('docLabels.ID_DOCUMENT') })
                  }} className="px-2.5 py-1 rounded-lg text-xs bg-blue-500/10 border border-blue-500/25 text-blue-300 hover:bg-blue-500/20">
                    {t('viewIdBtn')}
                  </button>
                )}
              </div>
            </div>
            {data.faceVerification.serviceUsed !== 'deepface-railway' && (
              <p className="text-amber-300 text-xs mt-2 bg-amber-500/10 border border-amber-500/20 rounded-lg px-3 py-2">
                {t('sharpFallbackWarning')}
              </p>
            )}
          </div>
        )}

        {/* Fraud Flags */}
        {data.fraudFlags?.length > 0 && (
          <div className="rounded-2xl p-5" style={{background:'rgba(239,68,68,0.04)',border:'1px solid rgba(239,68,68,0.15)'}}>
            <h2 className="text-red-400 font-semibold mb-3">{t('fraudFlagsTitle', { count: data.fraudFlags.length })}</h2>
            <div className="space-y-2">
              {data.fraudFlags.map((f: any, i: number) => (
                <div key={i} className="flex items-start gap-2 text-sm">
                  <span className="text-red-400 mt-0.5">•</span>
                  <div>
                    <span className="text-red-300 font-medium">{f.type}</span>
                    <span className="text-slate-400 ms-2">{t('similarityLabel', { similarity: f.similarity })}</span>
                    <div className="text-slate-500 text-xs mt-0.5">{(f.flags as string[]).join(' · ')}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Documents */}
        <div className="rounded-2xl p-5" style={{background:'rgba(255,255,255,0.03)',border:'1px solid rgba(255,255,255,0.08)'}}>
          <h2 className="text-white font-semibold mb-3">{t('documentsTitle', { count: data.documents?.length ?? 0 })}</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {data.documents?.map((doc: any) => {
              const fScore = doc.forensicsScore ?? 0
              const fColor = forensicsColor(fScore)
              const hasForensics = fScore > 0 || (doc.forensicsSignals?.length ?? 0) > 0
              return (
              <div key={doc.id} className="rounded-xl p-3 flex items-center justify-between gap-2"
                style={{
                  background: (doc.isFlagged || fScore >= 40) ? 'rgba(239,68,68,0.08)' : 'rgba(255,255,255,0.03)',
                  border: `1px solid ${(doc.isFlagged || fScore >= 40) ? 'rgba(239,68,68,0.2)' : 'rgba(255,255,255,0.07)'}`,
                }}>
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-slate-300 shrink-0"><DashboardIcon name={DOC_ICONS[doc.docType] ?? 'file'} className="w-5 h-5" /></span>
                  <div className="min-w-0">
                    <p className="text-slate-200 text-sm">{DOC_KEYS.has(doc.docType) ? t(`docLabels.${doc.docType}`) : doc.docType}</p>
                    {(doc.subType || doc.legalName) && (
                      <p className="text-slate-500 text-xs mt-0.5 truncate">
                        {doc.subType ? (DEGREE_KEYS.has(doc.subType) ? t(`degreeLabels.${doc.subType}`) : doc.subType) : ''}
                        {doc.subType && doc.legalName ? ' · ' : ''}
                        {doc.legalName ?? ''}
                      </p>
                    )}
                    <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                      <span className={`text-xs ${doc.isProcessed ? 'text-accent' : 'text-amber-400'}`}>
                        {doc.isProcessed ? t('docProcessed') : t('docProcessing')}
                      </span>
                      <span className="text-slate-600 text-xs">{doc.sizeKb} KB</span>
                      {hasForensics && (
                        <span className="text-xs font-medium" style={{ color: fColor }}>
                          <span className="inline-flex items-center gap-1"><DashboardIcon name="microscope" className="w-3.5 h-3.5" /> forensics {fScore}</span>
                        </span>
                      )}
                    </div>
                    {doc.isFlagged && <p className="text-red-400 text-xs mt-0.5">{doc.flagReason}</p>}
                    {doc.forensicsSignals?.length > 0 && (
                      <div className="mt-1 space-y-0.5">
                        {doc.forensicsSignals.map((sig: any) => (
                          <p key={sig.code} className="text-xs text-amber-400/80">• {sig.label}</p>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
                {doc.url && (
                  <button
                    type="button"
                    onClick={() => setPreview({
                      url: doc.url,
                      mimeType: doc.mimeType,
                      label: DOC_KEYS.has(doc.docType) ? t(`docLabels.${doc.docType}`) : doc.docType,
                    })}
                    className="shrink-0 px-3 py-1.5 rounded-lg text-xs text-blue-400 border border-blue-500/30 bg-blue-500/10 hover:bg-blue-500/20">
                    {t('viewDocBtn')}
                  </button>
                )}
              </div>
            )})}
          </div>
        </div>

        {/* Decision Panel */}
        {canDecide && (
          <div className="rounded-2xl p-5" style={{background:'rgba(255,255,255,0.03)',border:'1px solid rgba(255,255,255,0.08)'}}>
            <h2 className="text-white font-semibold mb-4">{t('decisionTitle')}</h2>

            <div className="mb-4">
              <label className="text-sm text-slate-300 mb-2 block">
                {t('decisionNotesLabel')}
                <span className="text-slate-500 text-xs ms-2">{t('decisionNotesHint')}</span>
              </label>
              <textarea value={notes} onChange={e => setNotes(e.target.value)}
                rows={3} placeholder={t('decisionNotesPlaceholder')}
                className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white text-sm focus:outline-none focus:border-blue-500/50 resize-none" />
            </div>

            {result && (
              <div className="mb-4 px-4 py-3 rounded-xl text-sm"
                style={{
                  background: result.type === 'success' ? 'rgba(16,185,129,0.1)' : 'rgba(239,68,68,0.1)',
                  border: `1px solid ${result.type === 'success' ? 'rgba(16,185,129,0.2)' : 'rgba(239,68,68,0.2)'}`,
                  color: result.type === 'success' ? '#34d399' : '#f87171',
                }}>
                {result.msg}
              </div>
            )}

            <div className="flex gap-3">
              <button onClick={() => decide('APPROVE')} disabled={submitting}
                className="flex-1 py-3 rounded-xl font-semibold text-sm text-white disabled:opacity-50 transition-all"
                style={{background:'linear-gradient(135deg,#10b981,#059669)'}}>
                {submitting ? '...' : t('approveBtn')}
              </button>
              <button onClick={() => decide('REJECT')} disabled={submitting}
                className="flex-1 py-3 rounded-xl font-semibold text-sm text-white disabled:opacity-50 transition-all"
                style={{background:'linear-gradient(135deg,#ef4444,#dc2626)'}}>
                {submitting ? '...' : t('rejectBtn')}
              </button>
            </div>
          </div>
        )}

        {/* Already decided */}
        {!canDecide && (
          <div className="rounded-2xl p-5 text-center"
            style={{background:'rgba(255,255,255,0.02)',border:'1px solid rgba(255,255,255,0.06)'}}>
            <p className="text-slate-400">
              {data.currentState === 'APPROVED' ? t('stateApproved') :
               data.currentState === 'REJECTED' ? t('stateRejected') :
               t('stateOther', { state: data.currentState })}
            </p>
            {data.rejectionReason && (
              <p className="text-slate-500 text-sm mt-2">{t('rejectionReasonPrefix', { reason: data.rejectionReason })}</p>
            )}
          </div>
        )}

          </>
        )}

      </div>

      <AdminDocumentModal
        open={!!preview}
        url={preview?.url ?? ''}
        mimeType={preview?.mimeType}
        label={preview?.label ?? t('defaultDocLabel')}
        onClose={() => setPreview(null)}
      />
    </div>
  )
}
