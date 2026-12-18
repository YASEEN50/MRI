'use client'

import { useState, useEffect, useCallback } from 'react'
import { useSession } from 'next-auth/react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import DoctorSubpageLayout from '@/components/doctor/DoctorSubpageLayout'
import { useAppLocale } from '@/hooks/useAppLocale'

interface TxRow {
  id: string
  type: string
  typeLabel: string
  status: string
  amountTotal: number
  receiverAmount: number
  platformFee: number
  txHash: string | null
  createdAt: string
}

const KNOWN_STATUSES = ['PENDING', 'COMPLETED', 'FAILED', 'REFUNDED'] as const

export default function DoctorTransactionsPage() {
  const { status } = useSession()
  const { dateLocale, dir } = useAppLocale()
  const t = useTranslations('doctorTransactions')
  const router = useRouter()
  const [balance, setBalance] = useState(0)
  const [items, setItems] = useState<TxRow[]>([])
  const [loading, setLoading] = useState(true)

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/doctor/transactions')
      const data = await res.json()
      if (data.data) {
        setBalance(data.data.balance ?? 0)
        setItems(data.data.items ?? [])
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

  const statusLabel = (s: string) =>
    KNOWN_STATUSES.includes(s as (typeof KNOWN_STATUSES)[number]) ? t(`statuses.${s}`) : s

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center">
        <div className="animate-spin w-8 h-8 border-2 border-emerald-500 border-t-transparent rounded-full" />
      </div>
    )
  }

  const backArrow = dir === 'rtl' ? '→' : '←'

  return (
    <DoctorSubpageLayout title={t('title')} subtitle={t('subtitle')} maxWidth="4xl">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3 p-4 rounded-2xl bg-purple-500/10 border border-purple-500/25">
        <div>
          <p className="text-slate-400 text-xs">{t('currentBalance')}</p>
          <p className="text-2xl font-bold text-purple-300" dir="ltr">
            {balance.toFixed(4)} π
          </p>
        </div>
        <Link
          href="/dashboard/doctor/withdrawals"
          className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-medium"
        >
          {t('withdrawBtn')}
        </Link>
      </div>

      {items.length === 0 ? (
        <p className="text-slate-500 text-sm text-center py-12">{t('empty')}</p>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-white/[0.08]">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-white/[0.03] text-slate-400 text-xs">
                <th className="text-start p-3 font-medium">{t('colDate')}</th>
                <th className="text-start p-3 font-medium">{t('colType')}</th>
                <th className="text-start p-3 font-medium">{t('colNet')}</th>
                <th className="text-start p-3 font-medium">{t('colStatus')}</th>
              </tr>
            </thead>
            <tbody>
              {items.map((tx) => (
                <tr key={tx.id} className="border-t border-white/[0.05] hover:bg-white/[0.02]">
                  <td className="p-3 text-slate-400 text-xs whitespace-nowrap">
                    {new Date(tx.createdAt).toLocaleString(dateLocale)}
                  </td>
                  <td className="p-3 text-white">{tx.typeLabel}</td>
                  <td className="p-3 text-emerald-400 font-medium" dir="ltr">
                    {tx.receiverAmount.toFixed(4)} π
                    {tx.platformFee > 0 && (
                      <span className="block text-slate-500 text-[10px]">
                        {t('fee', { amount: tx.platformFee.toFixed(4) })}
                      </span>
                    )}
                  </td>
                  <td className="p-3 text-xs">{statusLabel(tx.status)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Link
        href="/dashboard/doctor/schedule"
        className="inline-block mt-8 text-slate-400 text-sm hover:text-white"
      >
        {backArrow} {t('backToSchedule')}
      </Link>
    </DoctorSubpageLayout>
  )
}
