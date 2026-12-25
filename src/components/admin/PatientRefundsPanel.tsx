'use client'

import { useState, useEffect, useCallback, useRef } from 'react'
import { useSession } from 'next-auth/react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useAppLocale } from '@/hooks/useAppLocale'
import OwnerSubpageLayout from '@/components/owner/OwnerSubpageLayout'

interface RefundRow {
  id: string
  amount: number
  creditRefund: number
  status: string
  piPaymentId: string | null
  toAddress: string | null
  txHash: string | null
  instantConsultId: string | null
  appointmentId?: string | null
  purpose?: string | null
  adId?: string | null
  walletMode?: string | null
  failureReason?: string | null
  nextRetryAt?: string | null
  piUsername: string | null
  createdAt: string
  patientContact?: string
}

export default function PatientRefundsPanel({ backHref = '/owner' }: { backHref?: string }) {
  const { data: session, status } = useSession()
  const router = useRouter()
  const t = useTranslations('adminPatientRefunds')
  const { dateLocale } = useAppLocale()
  const [rows, setRows] = useState<RefundRow[]>([])
  const [loading, setLoading] = useState(true)
  const [msg, setMsg] = useState('')
  const [txInputs, setTxInputs] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState<string | null>(null)
  const [autoConfigured, setAutoConfigured] = useState(false)
  const autoAttemptedRef = useRef(false)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch('/api/admin/patient-refunds')
      const data = await res.json()
      const payload = data.data ?? {}
      setRows(Array.isArray(payload) ? payload : payload.rows ?? [])
      setAutoConfigured(!Array.isArray(payload) && payload.autoConfigured === true)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (status === 'unauthenticated') router.push('/login')
    if (status === 'authenticated' && session?.user?.role !== 'OWNER' && session?.user?.role !== 'ADMIN') {
      router.push('/unauthorized')
    }
  }, [status, session, router])

  useEffect(() => {
    if (status === 'authenticated') void load()
  }, [status, load])

  // Automatic completion on page open: once per load, only when the
  // app-wallet seed is configured. The ref guard plus the server-side
  // atomic claim make a re-render or second tab unable to pay twice.
  useEffect(() => {
    if (!autoConfigured || rows.length === 0 || autoAttemptedRef.current) return
    autoAttemptedRef.current = true
    const hasEligibleRow = rows.some(
      (r) => !r.nextRetryAt || new Date(r.nextRetryAt).getTime() <= Date.now(),
    )
    if (!hasEligibleRow) return
    void (async () => {
      setMsg(t('autoCompletingMsg'))
      const res = await fetch('/api/admin/patient-refunds', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'auto-all' }),
      })
      const data = await res.json()
      const sweep = data.data
      if (sweep && sweep.completed > 0) {
        setMsg(t('autoDoneMsg', { count: sweep.completed }))
      } else if (sweep?.failed?.length) {
        setMsg(`❌ ${sweep.failed[0].message}`)
      } else {
        setMsg('')
      }
      await load()
    })()
  }, [autoConfigured, rows, load, t])

  async function autoComplete(transactionId: string) {
    setBusy(transactionId)
    setMsg(t('autoCompletingMsg'))
    const res = await fetch('/api/admin/patient-refunds', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'auto', transactionId }),
    })
    const data = await res.json()
    if (!data.success || data.data?.error) {
      setMsg(`❌ ${data.error?.message ?? data.data?.message ?? t('failedFallback')}`)
    } else {
      setMsg(t('confirmedMsg'))
    }
    await load()
    setBusy(null)
  }

  async function complete(transactionId: string) {
    const txHash = txInputs[transactionId]?.trim()
    if (!txHash) {
      setMsg(t('enterTxid'))
      return
    }
    setBusy(transactionId)
    setMsg('')
    const res = await fetch('/api/admin/patient-refunds', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ transactionId, txHash }),
    })
    const data = await res.json()
    if (!data.success || data.data?.error) {
      setMsg(`❌ ${data.error?.message ?? data.data?.message ?? t('failedFallback')}`)
    } else {
      setMsg(t('confirmedMsg'))
    }
    await load()
    setBusy(null)
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center">
        <div className="animate-spin w-8 h-8 border-2 border-emerald-500 border-t-transparent rounded-full" />
      </div>
    )
  }

  return (
    <OwnerSubpageLayout backHref={session?.user?.role === "OWNER" ? backHref : "/admin"}
      title={t('title')}
      subtitle={t('subtitle')}
    >
      <div className="mb-6 p-4 rounded-xl bg-blue-500/10 border border-blue-500/30 text-sm text-blue-100">
        <p className="font-medium mb-1">{t('whenTitle')}</p>
        <p className="text-xs text-blue-200/90">
          {t('whenBody')}
        </p>
      </div>

      {!autoConfigured && rows.length > 0 && (
        <p className="mb-4 text-sm text-amber-300">{t('autoNotConfiguredMsg')}</p>
      )}

      {msg && (
        <p className={`mb-4 text-sm ${msg.startsWith('❌') ? 'text-red-400' : 'text-emerald-400'}`}>
          {msg}
        </p>
      )}

      <p className="text-slate-400 text-sm mb-4">{t('waitingCount', { count: rows.length })}</p>

      {rows.length === 0 ? (
        <p className="text-slate-500 text-center py-12">{t('empty')}</p>
      ) : (
        <div className="space-y-4">
          {rows.map((r) => {
            const retryDate = r.nextRetryAt ? new Date(r.nextRetryAt) : null
            const inCooldown = Boolean(
              retryDate && Number.isFinite(retryDate.getTime()) && retryDate.getTime() > Date.now(),
            )
            return (
            <div key={r.id} className="p-4 rounded-2xl bg-white/[0.03] border border-white/[0.08]">
              <div className="flex flex-wrap justify-between gap-2 mb-2">
                <div>
                  <p className="text-white font-medium">
                    @{r.piUsername ?? r.patientContact ?? t('patientFallback')}
                  </p>
                  <p className="text-slate-500 text-xs">{new Date(r.createdAt).toLocaleString(dateLocale)}</p>
                </div>
                <p className="text-emerald-400 font-semibold">{t('amountToWallet', { amount: r.amount.toFixed(4) })}</p>
              </div>
              <p className="text-amber-300 text-xs mb-2">
                {r.purpose === 'PAID_AD_REFUND' ? t('purposePaidAd') : r.purpose === 'APPOINTMENT_REFUND' ? t('purposeAppointment') : t('purposeInstant')}
                {' — '}{t('sendExactInstruction', { amount: r.amount.toFixed(4) })}
              </p>
              {r.creditRefund > 0 && (
                <p className="text-slate-400 text-xs mb-2">
                  {t('creditRefundNote', { amount: r.creditRefund.toFixed(4) })}
                </p>
              )}
              {r.piPaymentId && (
                <p className="text-slate-500 text-xs mb-1 break-all">Pi payment: {r.piPaymentId}</p>
              )}
              {r.toAddress && (
                <p className="text-slate-500 text-xs mb-2 break-all">→ {r.toAddress}</p>
              )}
              {r.failureReason && (
                <p className="text-red-300 text-xs mb-2 break-all">
                  {t('failureReasonLabel')}: {r.failureReason}
                </p>
              )}
              <div className="flex flex-wrap items-center gap-2 mt-3">
                <button
                  onClick={() => autoComplete(r.id)}
                  disabled={busy === r.id || inCooldown}
                  className="px-4 py-2 bg-emerald-500 hover:bg-emerald-400 text-white rounded-xl text-sm font-medium disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {busy === r.id
                    ? '...'
                    : inCooldown && retryDate
                      ? t('cooldownBtn', {
                          time: new Intl.DateTimeFormat(dateLocale, {
                            timeZone: 'Asia/Riyadh',
                            dateStyle: 'short',
                            timeStyle: 'short',
                          }).format(retryDate),
                        })
                      : t('autoCompleteBtn')}
                </button>
              </div>
              <p className="text-slate-500 text-xs mt-4 mb-2">{t('manualFallbackLabel')}</p>
              <div className="flex flex-wrap gap-2">
                <input
                  type="text"
                  placeholder={t('txidPlaceholder')}
                  value={txInputs[r.id] ?? ''}
                  onChange={(e) => setTxInputs((s) => ({ ...s, [r.id]: e.target.value }))}
                  className="flex-1 min-w-[200px] bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-white text-sm"
                />
                <button
                  onClick={() => complete(r.id)}
                  disabled={busy === r.id}
                  className="px-4 py-2 bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/30 text-emerald-300 rounded-xl text-sm disabled:opacity-50"
                >
                  {busy === r.id ? '...' : t('confirmTransferBtn')}
                </button>
              </div>
            </div>
          )})}
        </div>
      )}
    </OwnerSubpageLayout>
  )
}
