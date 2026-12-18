'use client'
import { useState, useEffect } from 'react'
import { useSession } from 'next-auth/react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import OwnerSubpageLayout from '@/components/owner/OwnerSubpageLayout'

interface PremioSettings {
  monthlyPrice: string
  yearlyPrice: string
  lifetimePrice: string
  isMonthlyEnabled: boolean
  isYearlyEnabled: boolean
  isLifetimeEnabled: boolean
}

export default function PremioSettingsPage() {
  const { data: session, status } = useSession()
  const router = useRouter()
  const t = useTranslations('ownerPremioSettings')
  const [settings, setSettings] = useState<PremioSettings>({
    monthlyPrice: '', yearlyPrice: '', lifetimePrice: '',
    isMonthlyEnabled: true, isYearlyEnabled: true, isLifetimeEnabled: true,
  })
  const [isLoading, setIsLoading] = useState(true)
  const [isSaving, setIsSaving] = useState(false)
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null)

  useEffect(() => {
    if (status === 'unauthenticated') router.push('/login')
    if (status === 'authenticated' && session?.user?.role !== 'OWNER') router.push('/unauthorized')
  }, [status, session, router])

  useEffect(() => { fetchSettings() }, [])

  async function fetchSettings() {
    try {
      const res = await fetch('/api/owner/premio-settings')
      const data = await res.json()
      if (data.success && data.data) {
        setSettings({
          monthlyPrice: data.data.monthlyPrice?.toString() ?? '',
          yearlyPrice: data.data.yearlyPrice?.toString() ?? '',
          lifetimePrice: data.data.lifetimePrice?.toString() ?? '',
          isMonthlyEnabled: data.data.isMonthlyEnabled ?? true,
          isYearlyEnabled: data.data.isYearlyEnabled ?? true,
          isLifetimeEnabled: data.data.isLifetimeEnabled ?? true,
        })
      }
    } catch {} finally { setIsLoading(false) }
  }

  async function handleSave() {
    setIsSaving(true)
    setMessage(null)
    try {
      const res = await fetch('/api/owner/premio-settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          monthlyPrice: parseFloat(settings.monthlyPrice) || 0,
          yearlyPrice: parseFloat(settings.yearlyPrice) || 0,
          lifetimePrice: parseFloat(settings.lifetimePrice) || 0,
          isMonthlyEnabled: settings.isMonthlyEnabled,
          isYearlyEnabled: settings.isYearlyEnabled,
          isLifetimeEnabled: settings.isLifetimeEnabled,
        }),
      })
      const data = await res.json()
      if (data.success) setMessage({ type: 'success', text: t('saveSuccess') })
      else setMessage({ type: 'error', text: data.error?.message || t('errorGeneric') })
    } catch { setMessage({ type: 'error', text: t('connectionError') }) }
    finally { setIsSaving(false) }
  }

  if (isLoading) return (
    <div className="min-h-screen bg-background flex items-center justify-center">
      <div className="animate-spin w-8 h-8 border-2 border-primary border-t-transparent rounded-full" />
    </div>
  )

  const plans = [
    { key: 'monthly' as const, label: t('monthlyLabel'), desc: t('monthlyDesc'), enabled: 'isMonthlyEnabled' as const, price: 'monthlyPrice' as const },
    { key: 'yearly' as const, label: t('yearlyLabel'), desc: t('yearlyDesc'), enabled: 'isYearlyEnabled' as const, price: 'yearlyPrice' as const },
    { key: 'lifetime' as const, label: t('lifetimeLabel'), desc: t('lifetimeDesc'), enabled: 'isLifetimeEnabled' as const, price: 'lifetimePrice' as const },
  ]

  return (
    <OwnerSubpageLayout title={t('title')} subtitle={t('subtitle')}>

        {message && (
          <div className={`mb-6 px-4 py-3 rounded-xl text-sm font-medium ${message.type === 'success' ? 'bg-emerald-500/10 border border-emerald-500/20 text-emerald-400' : 'bg-red-500/10 border border-red-500/20 text-red-400'}`}>
            {message.text}
          </div>
        )}

        <div className="space-y-4">
          {plans.map(plan => (
            <div key={plan.key} className="bg-white/[0.03] border border-white/[0.08] rounded-2xl p-5">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h3 className="text-white font-semibold">{plan.label}</h3>
                  <p className="text-slate-400 text-xs mt-0.5">{plan.desc}</p>
                </div>
                <button onClick={() => setSettings(s => ({ ...s, [plan.enabled]: !s[plan.enabled] }))}
                  dir="ltr" className={`w-12 h-6 rounded-full transition-colors ${settings[plan.enabled] ? 'bg-emerald-500' : 'bg-slate-600'}`}>
                  <div className={`w-5 h-5 bg-white rounded-full mx-0.5 transition-transform ${settings[plan.enabled] ? 'translate-x-6' : 'translate-x-0'}`} />
                </button>
              </div>
              <div className="flex items-center gap-3">
                <input type="number" value={settings[plan.price]}
                  onChange={e => setSettings(s => ({ ...s, [plan.price]: e.target.value }))}
                  placeholder="0.00" min="0" step="0.01"
                  disabled={!settings[plan.enabled]}
                  className="flex-1 bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-white text-sm focus:outline-none focus:border-emerald-500/50 disabled:opacity-40" />
                <span className="text-slate-400 text-sm">Pi</span>
              </div>
            </div>
          ))}
        </div>

        <button onClick={handleSave} disabled={isSaving}
          className="w-full mt-6 py-3 bg-primary hover:bg-primary-400 disabled:opacity-50 text-white rounded-xl font-medium transition-all shadow-glow-primary">
          {isSaving ? t('saving') : t('saveBtn')}
        </button>
    </OwnerSubpageLayout>
  )
}
