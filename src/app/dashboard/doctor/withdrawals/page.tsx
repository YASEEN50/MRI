'use client'

import { useState, useEffect, useCallback } from 'react'
import { useSession } from 'next-auth/react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import DoctorSubpageLayout from '@/components/doctor/DoctorSubpageLayout'
import { useAppLocale } from '@/hooks/useAppLocale'

interface WithdrawalRow {
  id: string
  amount: number
  status: string
  piUsername: string | null
  txHash: string | null
  rejectionReason: string | null
  createdAt: string
}

const KNOWN_STATUSES = ['PENDING', 'PROCESSING', 'COMPLETED', 'REJECTED', 'FAILED'] as const

export default function DoctorWithdrawalsPage() {
  const { status } = useSession()
  const { dateLocale, dir } = useAppLocale()
  const t = useTranslations('doctorWithdrawals')
  const router = useRouter()
  const [balance, setBalance] = useState(0)
  const [minWithdrawal, setMinWithdrawal] = useState(1)
  const [requests, setRequests] = useState<WithdrawalRow[]>([])
  const [amount, setAmount] = useState('')
  const [loading, setLoading] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [message, setMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/doctor/withdrawals')
      const data = await res.json()
      if (data.data) {
        setBalance(data.data.balance ?? 0)
        setMinWithdrawal(data.data.minWithdrawal ?? 1)
        setRequests(data.data.requests ?? [])
      }
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (status === 'unauthenticated') router.push('/login')
  }, [status, router])

  useEffect(() => {
    void load()
  }, [load])

  async function submitWithdrawal() {
    const value = parseFloat(amount)
    if (!value || value <= 0) {
      setMessage({ type: 'err', text: t('invalidAmount') })
      return
    }
    setSubmitting(true)
    setMessage(null)
    try {
      const res = await fetch('/api/doctor/withdrawals', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ amount: value }),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok || !data?.success || data?.data?.error) {
        setMessage({ type: 'err', text: data?.error?.message ?? data?.data?.message ?? t('requestFailed') })
      } else {
        setMessage({ type: 'ok', text: data.data.message ?? t('requestSent') })
        setAmount('')
        await load()
      }
    } catch {
      setMessage({ type: 'err', text: t('requestFailed') })
    } finally {
      setSubmitting(false)
    }
  }

  const statusLabel = (s: string) =>
    KNOWN_STATUSES.includes(s as (typeof KNOWN_STATUSES)[number]) ? t(`statuses.${s}`) : s

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center">
        <div className="animate-spin w-8 h-8 border-2 border-emerald-500 border-t-transparent rounded-full" />
      </div>
    )
  }

  const hasOpen = requests.some((r) => r.status === 'PENDING' || r.status === 'PROCESSING')
  const backArrow = dir === 'rtl' ? '→' : '←'

  return (
    <DoctorSubpageLayout title={t('title')} subtitle={t('subtitle')}>
      <div className="mb-6 p-4 rounded-xl bg-purple-500/10 border border-purple-500/25 text-sm text-purple-200">
        <p>{t('introLine1')}</p>
        <p className="text-slate-400 text-xs mt-2">
          {t('introLine2Prefix')}{' '}
          <Link href="/profile" className="text-purple-300 underline">
            {t('profileLink')}
          </Link>
          .
        </p>
      </div>

      <div className="bg-white/[0.03] border border-white/[0.08] rounded-2xl p-5 mb-6">
        <p className="text-slate-400 text-xs mb-1">{t('availableBalance')}</p>
        <p className="text-3xl font-bold text-emerald-400" dir="ltr">
          {balance.toFixed(4)} π
        </p>
      </div>

      {message && (
        <p
          className={`mb-4 text-sm ${message.type === 'err' ? 'text-red-400' : 'text-emerald-400'}`}
        >
          {message.text}
        </p>
      )}

      <div className="bg-white/[0.03] border border-white/[0.08] rounded-2xl p-5 mb-8 space-y-4">
        <h2 className="text-white font-semibold">{t('newRequestTitle')}</h2>
        <div className="flex gap-3 items-end">
          <div className="flex-1">
            <label className="block text-slate-400 text-xs mb-1">{t('amountLabel')}</label>
            <input
              type="number"
              step="0.0001"
              min={minWithdrawal}
              max={balance}
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              disabled={hasOpen || balance < minWithdrawal}
              placeholder={t('amountPlaceholder', { min: minWithdrawal })}
              className="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-white text-sm"
              dir="ltr"
            />
          </div>
          <button
            type="button"
            disabled={submitting || hasOpen || balance < minWithdrawal}
            onClick={() => void submitWithdrawal()}
            className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-sm font-medium"
          >
            {submitting ? '...' : t('submitBtn')}
          </button>
        </div>
        {hasOpen && (
          <p className="text-amber-400 text-xs">{t('openRequestWarning')}</p>
        )}
        <button
          type="button"
          onClick={() => setAmount(String(balance))}
          disabled={hasOpen || balance < minWithdrawal}
          className="text-xs text-slate-400 hover:text-white underline"
        >
          {t('withdrawAllBtn')}
        </button>
      </div>

      <h2 className="text-white font-semibold mb-3">{t('historyTitle')}</h2>
      {requests.length === 0 ? (
        <p className="text-slate-500 text-sm py-6 text-center">{t('empty')}</p>
      ) : (
        <div className="space-y-3">
          {requests.map((r) => (
            <div
              key={r.id}
              className="p-4 rounded-2xl bg-white/[0.03] border border-white/[0.08]"
            >
              <div className="flex justify-between items-start gap-2">
                <span className="text-white font-medium" dir="ltr">
                  {r.amount.toFixed(4)} π
                </span>
                <span className="text-xs text-slate-400">{statusLabel(r.status)}</span>
              </div>
              <p className="text-slate-500 text-xs mt-1">
                {new Date(r.createdAt).toLocaleString(dateLocale)}
                {r.piUsername && ` — @${r.piUsername}`}
              </p>
              {r.txHash && (
                <p className="text-emerald-400/80 text-xs mt-1 truncate" dir="ltr">
                  tx: {r.txHash}
                </p>
              )}
              {r.rejectionReason && (
                <p className="text-red-400/80 text-xs mt-1">{r.rejectionReason}</p>
              )}
            </div>
          ))}
        </div>
      )}

      <Link
        href="/dashboard/doctor/analytics"
        className="inline-block mt-8 text-slate-400 text-sm hover:text-white"
      >
        {backArrow} {t('backToAnalytics')}
      </Link>
    </DoctorSubpageLayout>
  )
}
