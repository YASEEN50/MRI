'use client'

import { useState, useEffect } from 'react'
import { useTranslations } from 'next-intl'
import DoctorSubpageLayout from '@/components/doctor/DoctorSubpageLayout'
import { useAppLocale } from '@/hooks/useAppLocale'
import PremioBadge from '@/components/premio/PremioBadge'
import { useSession } from 'next-auth/react'
import { useRouter } from 'next/navigation'
import { payForPremioPlan, piPaymentErrorMessage } from '@/lib/pi/pi-payment-client'
import PiPaymentConsent from '@/components/payments/PiPaymentConsent'
import type { PremioTier } from '@/lib/premio/tiers'
import { DashboardIcon, type DashboardIconName } from '@/components/dashboard/DashboardIcon'

interface PremioSettings {
  monthlyPrice: number
  yearlyPrice: number
  lifetimePrice: number
  isMonthlyEnabled: boolean
  isYearlyEnabled: boolean
  isLifetimeEnabled: boolean
}

interface ActivePremio {
  type: string
  status: string
  expiryDate: string | null
  startDate: string
  tier?: PremioTier
}

type Plan = { key: string; label: string; icon: DashboardIconName; price: number; desc: string; tier: PremioTier }

const BENEFIT_KEYS = [
  'benefit_listing',
  'benefit_badge',
  'benefit_featured',
  'benefit_analytics_basic',
  'benefit_analytics_full',
  'benefit_analytics_referrals',
] as const

const BENEFIT_TIERS: Record<(typeof BENEFIT_KEYS)[number], PremioTier[]> = {
  benefit_listing: ['BASIC', 'PRO', 'ELITE'],
  benefit_badge: ['PRO', 'ELITE'],
  benefit_featured: ['PRO', 'ELITE'],
  benefit_analytics_basic: ['BASIC', 'PRO', 'ELITE'],
  benefit_analytics_full: ['PRO', 'ELITE'],
  benefit_analytics_referrals: ['ELITE'],
}

export default function DoctorPremioPage() {
  const { status } = useSession()
  const router = useRouter()
  const { dateLocale } = useAppLocale()
  const tp = useTranslations('premio')
  const t = useTranslations('doctorPremio')
  const [settings, setSettings] = useState<PremioSettings | null>(null)
  const [activePremio, setActivePremio] = useState<ActivePremio | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [selectedPlan, setSelectedPlan] = useState<string | null>(null)
  const [isPaying, setIsPaying] = useState(false)
  const [paymentConsent, setPaymentConsent] = useState(false)
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null)

  useEffect(() => { if (status === 'unauthenticated') router.push('/login') }, [status, router])
  useEffect(() => { fetchData() }, [])

  async function fetchData() {
    try {
      const [s, p] = await Promise.all([fetch('/api/premio/settings'), fetch('/api/premio/my-premio')])
      const sd = await s.json()
      const pd = await p.json()
      if (sd.success) setSettings(sd.data)
      if (pd.success) setActivePremio(pd.data)
    } finally { setIsLoading(false) }
  }

  async function handleSubscribe() {
    if (!selectedPlan || !settings) return
    if (!paymentConsent) {
      setMessage({ type: 'error', text: t('consentRequired') })
      return
    }
    let price = 0
    let label = ''
    if (selectedPlan === 'MONTHLY') { price = settings.monthlyPrice; label = t('types.MONTHLY') }
    else if (selectedPlan === 'YEARLY') { price = settings.yearlyPrice; label = t('types.YEARLY') }
    else if (selectedPlan === 'LIFETIME') { price = settings.lifetimePrice; label = t('types.LIFETIME') }
    else return

    setIsPaying(true)
    setMessage(null)
    try {
      await payForPremioPlan(
        selectedPlan as 'MONTHLY' | 'YEARLY' | 'LIFETIME',
        price,
        label,
      )
      setMessage({ type: 'success', text: t('subscribeSuccess') })
      fetchData()
    } catch (err) {
      setMessage({ type: 'error', text: piPaymentErrorMessage(err) })
    } finally { setIsPaying(false) }
  }

  const premioTypeLabel = (type: string) => {
    if (type === 'MONTHLY') return t('types.MONTHLY')
    if (type === 'YEARLY') return t('types.YEARLY')
    if (type === 'LIFETIME') return t('types.LIFETIME')
    if (type === 'FREE_GIFT') return t('types.FREE_GIFT')
    return type
  }

  const plans: Plan[] = settings ? [
    ...(settings.isMonthlyEnabled ? [{ key: 'MONTHLY', label: t('types.MONTHLY'), icon: 'calendar' as const, price: settings.monthlyPrice, desc: tp('tier_basic'), tier: 'BASIC' as const }] : []),
    ...(settings.isYearlyEnabled ? [{ key: 'YEARLY', label: t('types.YEARLY'), icon: 'star' as const, price: settings.yearlyPrice, desc: tp('tier_pro'), tier: 'PRO' as const }] : []),
    ...(settings.isLifetimeEnabled ? [{ key: 'LIFETIME', label: t('types.LIFETIME'), icon: 'infinity' as const, price: settings.lifetimePrice, desc: tp('tier_elite'), tier: 'ELITE' as const }] : []),
  ] : []

  if (isLoading) return (
    <div className="min-h-screen bg-slate-950 flex items-center justify-center">
      <div className="animate-spin w-8 h-8 border-2 border-emerald-500 border-t-transparent rounded-full" />
    </div>
  )

  return (
    <DoctorSubpageLayout title={t('title')} subtitle={t('subtitle')}>
      {message && (
        <div className={`mb-6 px-4 py-3 rounded-xl text-sm font-medium ${message.type === 'success' ? 'bg-emerald-500/10 border border-emerald-500/20 text-emerald-400' : 'bg-red-500/10 border border-red-500/20 text-red-400'}`}>
          {message.text}
        </div>
      )}

      <div className="mb-6 p-4 rounded-xl bg-purple-500/10 border border-purple-500/25">
        <p className="text-purple-300 text-sm">
          {t('piOnlyPrefix')} <strong>{t('piOnlyOnly')}</strong> {t('piOnlySuffix')} <strong>Pi</strong> {t('piOnlyEnd')}
        </p>
      </div>

      {activePremio && (
        <div className="bg-emerald-500/10 border border-emerald-500/20 rounded-2xl p-5 mb-6">
          <div className="flex items-center gap-3 flex-wrap">
            <span className="text-purple-400 shrink-0"><DashboardIcon name="gem" className="w-7 h-7" /></span>
            <div>
              <p className="text-emerald-400 font-semibold flex items-center gap-2 flex-wrap">
                {t('activeTitle', { type: premioTypeLabel(activePremio.type) })}
                {activePremio.tier && <PremioBadge tier={activePremio.tier} size="md" />}
              </p>
              <p className="text-slate-400 text-sm mt-0.5">
                {activePremio.expiryDate
                  ? t('expiresOn', { date: new Date(activePremio.expiryDate).toLocaleDateString(dateLocale) })
                  : t('neverExpires')}
              </p>
            </div>
          </div>
        </div>
      )}

      <div className="bg-white/[0.03] border border-white/[0.08] rounded-2xl p-5 mb-6 overflow-x-auto">
        <h3 className="text-white font-semibold mb-4">{tp('tiers_title')}</h3>
        <table className="w-full text-sm min-w-[480px]">
          <thead>
            <tr className="text-slate-400 border-b border-white/10">
              <th className="text-start py-2 pe-4" />
              <th className="py-2 px-2 text-center">{tp('tier_basic')}</th>
              <th className="py-2 px-2 text-center">{tp('tier_pro')}</th>
              <th className="py-2 px-2 text-center">{tp('tier_elite')}</th>
            </tr>
          </thead>
          <tbody>
            {BENEFIT_KEYS.map(key => (
              <tr key={key} className="border-b border-white/5">
                <td className="py-2.5 pe-4 text-slate-300">{tp(key)}</td>
                {(['BASIC', 'PRO', 'ELITE'] as PremioTier[]).map(tier => (
                  <td key={tier} className="py-2.5 text-center">
                    {BENEFIT_TIERS[key].includes(tier) ? <DashboardIcon name="check" className="w-4 h-4 text-emerald-400 mx-auto" /> : '—'}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {!activePremio && plans.length > 0 && (
        <>
          <h3 className="text-white font-semibold mb-4">{t('choosePlan')}</h3>
          <div className="space-y-3 mb-6">
            {plans.map(plan => (
              <button
                key={plan.key}
                onClick={() => setSelectedPlan(plan.key)}
                className={`w-full text-start px-5 py-4 rounded-2xl border transition-all ${selectedPlan === plan.key ? 'bg-emerald-500/10 border-emerald-500/30' : 'bg-white/[0.03] border-white/[0.08] hover:border-white/[0.15]'}`}
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <span className="text-purple-300 shrink-0"><DashboardIcon name={plan.icon} className="w-6 h-6" /></span>
                    <div>
                      <p className={`font-semibold flex items-center gap-2 ${selectedPlan === plan.key ? 'text-emerald-400' : 'text-white'}`}>
                        {plan.label}
                        <PremioBadge tier={plan.tier} />
                      </p>
                      <p className="text-slate-400 text-xs mt-0.5">{plan.desc}</p>
                    </div>
                  </div>
                  <p className="text-white font-bold" dir="ltr">{plan.price} π</p>
                </div>
              </button>
            ))}
          </div>
          <PiPaymentConsent
            checked={paymentConsent}
            onCheckedChange={setPaymentConsent}
            amount={plans.find(p => p.key === selectedPlan)?.price}
            serviceLabel={t('serviceLabel')}
          />
          <button
            onClick={handleSubscribe}
            disabled={!selectedPlan || isPaying || !paymentConsent}
            className="w-full bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-400 disabled:opacity-40 text-white font-semibold py-3 rounded-xl transition-all"
          >
            {isPaying
              ? t('paying')
              : selectedPlan
                ? t('payBtn', {
                    price: String(plans.find(p => p.key === selectedPlan)?.price ?? ''),
                    label: plans.find(p => p.key === selectedPlan)?.label ?? '',
                  })
                : t('selectToContinue')}
          </button>
        </>
      )}

      {!activePremio && plans.length === 0 && (
        <p className="text-slate-400 text-sm text-center py-8">{t('noPlans')}</p>
      )}
    </DoctorSubpageLayout>
  )
}
