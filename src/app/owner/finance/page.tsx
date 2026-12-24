'use client'
import { useState, useEffect, useCallback } from 'react'
import { useSession } from 'next-auth/react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import OwnerSubpageLayout from '@/components/owner/OwnerSubpageLayout'
import { useTranslations } from 'next-intl'
import { useAppLocale } from '@/hooks/useAppLocale'

interface FinanceSummary {
  totalPlatformRevenue: number; consultationsRevenue: number; premioRevenue: number; adsRevenue: number
  grossVolumePi: number; completedTransactionsCount: number; escrowPendingPi: number; doctorPayableBalancePi: number
  pendingWithdrawalsCount: number; pendingWithdrawalsPi: number; completedWithdrawalsPi: number
  pendingRefundsCount: number; pendingRefundsPi: number; activePremios: number; activeAds: number
  platformFeeRate: number; minDoctorWithdrawalPi: number
}
interface FinanceTx {
  id: string; type: string; status: string; amountTotal: number; platformFee: number; receiverAmount: number
  txHash: string | null; createdAt: string; userLabel: string; doctorName: string | null
}
const TX_LABEL_KEYS: Record<string, string> = {
  APPOINTMENT_FEE: 'appointmentFee', INSTANT_CONSULT: 'instantConsult', DEPOSIT: 'deposit',
  FINAL_PAYMENT: 'finalPayment', PREMIO_PURCHASE: 'premioPurchase', PAID_AD: 'paidAd',
  DOCTOR_WITHDRAWAL: 'doctorWithdrawal', REFUND: 'refund', REFERRAL_REWARD: 'referralReward',
}

export default function OwnerFinancePage() {
  const { data: session, status } = useSession()
  const router = useRouter()
  const tx = useTranslations('ownerFinance')
  const to = useTranslations('owner')
  const { dateLocale } = useAppLocale()
  const [summary, setSummary] = useState<FinanceSummary | null>(null)
  const [transactions, setTransactions] = useState<FinanceTx[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    setLoading(true); setError('')
    try {
      const res = await fetch('/api/owner/finance')
      const json = await res.json()
      if (!res.ok || !json.success) { setError(json?.error?.message ?? tx('loadError')); return }
      setSummary(json.data.summary)
      setTransactions(json.data.recentTransactions ?? [])
    } catch { setError(tx('connectionError')) } finally { setLoading(false) }
  }, [tx])

  useEffect(() => {
    if (status === 'unauthenticated') router.push('/login')
    if (status === 'authenticated' && session?.user?.role !== 'OWNER') router.push('/unauthorized')
  }, [status, session, router])

  useEffect(() => {
    if (status === 'authenticated' && session?.user?.role === 'OWNER') void load()
  }, [status, session, load])

  return (
    <OwnerSubpageLayout title={tx('title')} subtitle={tx('subtitle')} maxWidth="7xl">
      {error && <div className="mb-6 px-4 py-3 rounded-xl bg-red-500/10 border border-red-500/25 text-red-300 text-sm">{error}</div>}
      {loading || !summary ? (
        <div className="flex justify-center py-20"><div className="animate-spin w-8 h-8 border-2 border-emerald-500 border-t-transparent rounded-full" /></div>
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <Link href="/owner/withdrawals" className="rounded-2xl p-5 bg-emerald-500/10 border border-emerald-500/30 hover:bg-emerald-500/15 transition-all">
              <p className="text-white font-semibold text-sm">{to('qa_withdrawals')}</p>
              <p className="text-2xl font-bold text-emerald-300 mt-1" dir="ltr">{summary.pendingWithdrawalsCount} · {summary.pendingWithdrawalsPi.toFixed(4)} π</p>
              <p className="text-xs text-slate-400 mt-1">{to('qa_withdrawals_desc')} · {to('stat_pending')}</p>
            </Link>
            <Link href="/owner/patient-refunds" className="rounded-2xl p-5 bg-sky-500/10 border border-sky-500/30 hover:bg-sky-500/15 transition-all">
              <p className="text-white font-semibold text-sm">{to('qa_refunds')}</p>
              <p className="text-2xl font-bold text-sky-300 mt-1" dir="ltr">{summary.pendingRefundsCount} · {summary.pendingRefundsPi.toFixed(4)} π</p>
              <p className="text-xs text-slate-400 mt-1">{to('qa_refunds_desc')} · {to('stat_pending')}</p>
            </Link>
            <Link href="/owner/ads" className="rounded-2xl p-5 mpi-card hover:border-amber-500/30 transition-all">
              <p className="text-white font-semibold text-sm">{to('qa_ads')}</p>
              <p className="text-2xl font-bold text-amber-300 mt-1" dir="ltr">{summary.activeAds} · {summary.adsRevenue.toFixed(4)} π</p>
              <p className="text-xs text-slate-400 mt-1">{to('qa_ads_desc')}</p>
            </Link>
            <Link href="/owner/premio-settings" className="rounded-2xl p-5 mpi-card hover:border-purple-500/30 transition-all">
              <p className="text-white font-semibold text-sm">{to('qa_premio')}</p>
              <p className="text-2xl font-bold text-purple-300 mt-1" dir="ltr">{summary.activePremios} · {summary.premioRevenue.toFixed(4)} π</p>
              <p className="text-xs text-slate-400 mt-1">{to('qa_premio_desc')}</p>
            </Link>
            <Link href="/owner/give-premio" className="rounded-2xl p-5 mpi-card hover:border-teal-500/30 transition-all">
              <p className="text-white font-semibold text-sm">{to('qa_give_premio')}</p>
              <p className="text-xs text-slate-400 mt-2">{to('qa_give_premio_desc')}</p>
            </Link>
            <Link href="/owner/settings" className="rounded-2xl p-5 mpi-card hover:border-violet-500/30 transition-all">
              <p className="text-white font-semibold text-sm">{tx('settingsLink')}</p>
              <p className="text-xs text-slate-400 mt-2">{tx('currentFee', { rate: (summary.platformFeeRate * 100).toFixed(1) })}</p>
            </Link>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-2xl p-5 bg-emerald-500/10 border border-emerald-500/25">
              <p className="text-xs text-emerald-300 mb-1">{tx('netRevenue')}</p>
              <p className="text-2xl font-bold text-white" dir="ltr">{summary.totalPlatformRevenue.toFixed(4)} π</p>
              <p className="text-xs text-slate-400 mt-1">{tx('currentFee', { rate: (summary.platformFeeRate * 100).toFixed(1) })}</p>
            </div>
            <div className="rounded-2xl p-5 bg-blue-500/10 border border-blue-500/25">
              <p className="text-xs text-blue-300 mb-1">{tx('grossVolume')}</p>
              <p className="text-2xl font-bold text-white" dir="ltr">{summary.grossVolumePi.toFixed(4)} π</p>
              <p className="text-xs text-slate-400 mt-1">{tx('completedTxCount', { count: summary.completedTransactionsCount })}</p>
            </div>
            <div className="rounded-2xl p-5 bg-amber-500/10 border border-amber-500/25">
              <p className="text-xs text-amber-300 mb-1">{tx('doctorPayables')}</p>
              <p className="text-2xl font-bold text-white" dir="ltr">{summary.doctorPayableBalancePi.toFixed(4)} π</p>
              <p className="text-xs text-slate-400 mt-1">{tx('escrowAmount', { amount: summary.escrowPendingPi.toFixed(4) })}</p>
            </div>
            <div className="rounded-2xl p-5 bg-purple-500/10 border border-purple-500/25">
              <p className="text-xs text-purple-300 mb-1">{tx('pendingPayouts')}</p>
              <p className="text-2xl font-bold text-white" dir="ltr">{(summary.pendingWithdrawalsPi + summary.pendingRefundsPi).toFixed(4)} π</p>
              <p className="text-xs text-slate-400 mt-1">{tx('pendingBreakdown', { withdrawals: summary.pendingWithdrawalsCount, refunds: summary.pendingRefundsCount })}</p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="rounded-2xl p-5 mpi-card"><p className="text-slate-400 text-xs">{tx('consultationsCommission')}</p><p className="text-xl font-bold text-teal-300 mt-1" dir="ltr">{summary.consultationsRevenue.toFixed(4)} π</p></div>
            <div className="rounded-2xl p-5 mpi-card"><p className="text-slate-400 text-xs">{tx('premioSubscriptions', { count: summary.activePremios })}</p><p className="text-xl font-bold text-violet-300 mt-1" dir="ltr">{summary.premioRevenue.toFixed(4)} π</p></div>
            <div className="rounded-2xl p-5 mpi-card"><p className="text-slate-400 text-xs">{tx('paidAds', { count: summary.activeAds })}</p><p className="text-xl font-bold text-amber-300 mt-1" dir="ltr">{summary.adsRevenue.toFixed(4)} π</p></div>
          </div>

          <div className="rounded-2xl p-5 mpi-card">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-white font-semibold text-base">{tx('recentTransactions')}</h2>
              <button type="button" onClick={() => void load()} className="text-xs px-3 py-1.5 rounded-lg bg-white/5 border border-white/10 text-slate-300 hover:text-white">{tx('refreshBtn')}</button>
            </div>
            {transactions.length === 0 ? (
              <p className="text-slate-500 text-sm text-center py-8">{tx('empty')}</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-slate-400 text-xs border-b border-white/10">
                      <th className="py-2.5 px-2 text-start">{tx('colType')}</th><th className="py-2.5 px-2 text-start">{tx('colStatus')}</th><th className="py-2.5 px-2 text-start">{tx('colUser')}</th>
                      <th className="py-2.5 px-2 text-start">{tx('colTotal')}</th><th className="py-2.5 px-2 text-start">{tx('colPlatformFee')}</th><th className="py-2.5 px-2 text-start">{tx('colDoctorShare')}</th><th className="py-2.5 px-2 text-start">{tx('colDate')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {transactions.map((t) => (
                      <tr key={t.id} className="border-b border-white/5 hover:bg-white/[0.02]">
                        <td className="py-2.5 px-2 text-white">{TX_LABEL_KEYS[t.type] ? tx(`txTypes.${TX_LABEL_KEYS[t.type]}`) : t.type}</td>
                        <td className="py-2.5 px-2"><span className="text-xs px-2 py-0.5 rounded-full bg-white/5 border border-white/10 text-slate-300">{t.status}</span></td>
                        <td className="py-2.5 px-2 text-slate-300 text-xs"><div>{t.userLabel}</div>{t.doctorName && <div className="text-slate-500">{t.doctorName}</div>}</td>
                        <td className="py-2.5 px-2 text-white font-medium" dir="ltr">{t.amountTotal.toFixed(4)} π</td>
                        <td className="py-2.5 px-2 text-emerald-400" dir="ltr">{t.platformFee.toFixed(4)} π</td>
                        <td className="py-2.5 px-2 text-sky-300" dir="ltr">{t.receiverAmount.toFixed(4)} π</td>
                        <td className="py-2.5 px-2 text-slate-500 text-xs">{new Date(t.createdAt).toLocaleString(dateLocale)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </OwnerSubpageLayout>
  )
}
