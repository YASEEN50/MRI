'use client'
// src/app/onboarding/facility/page.tsx

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useSession } from 'next-auth/react'
import { useTranslations } from 'next-intl'
import { CountryCitySelect } from '@/components/geo/CountryCitySelect'
import AppBackBar from '@/components/common/AppBackBar'
import { useAppLocale } from '@/hooks/useAppLocale'

const FACILITY_TYPE_KEYS = [
  'CLINIC',
  'HOSPITAL',
  'MEDICAL_CENTER',
  'LABORATORY',
  'PHARMACY',
  'SCIENTIFIC_INSTITUTE',
  'UNIVERSITY',
  'MEDICAL_COLLEGE',
] as const

export default function FacilityOnboardingPage() {
  const router = useRouter()
  const { dir } = useAppLocale()
  const t = useTranslations('onboarding')
  const { update } = useSession()
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState('')

  const [form, setForm] = useState({
    name: '',
    type: '',
    phone: '',
    country: 'SA',
    city: '',
    address: '',
    licenseNumber: '',
    licenseExpiryDate: '',
    description: '',
  })

  function handleChange(
    e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>,
  ) {
    setForm((prev) => ({ ...prev, [e.target.name]: e.target.value }))
  }

  async function handleSubmit() {
    if (!form.name || !form.type || !form.phone || !form.licenseNumber) {
      setError(t('common.allRequiredFields'))
      return
    }
    setIsLoading(true)
    setError('')
    try {
      const res = await fetch('/api/onboarding/facility', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      })
      const data = await res.json()
      if (!res.ok || data.data?.error) {
        setError(data.error?.message || data.data?.message || t('common.errorGeneric'))
        return
      }
      await update({ isProfileComplete: true })
      router.push('/facility/verify')
    } catch {
      setError(t('common.errorConnection'))
    } finally {
      setIsLoading(false)
    }
  }

  return (
    <>
      <AppBackBar />
      <div className="min-h-screen bg-[#0a0f1e] flex items-center justify-center p-4" dir={dir}>
        <div className="fixed inset-0 bg-[linear-gradient(rgba(16,185,129,0.03)_1px,transparent_1px),linear-gradient(90deg,rgba(16,185,129,0.03)_1px,transparent_1px)] bg-[size:64px_64px]" />

        <div className="relative w-full max-w-lg">
          <div className="text-center mb-8">
            <div className="text-4xl mb-3">🏥</div>
            <h1 className="text-2xl font-bold text-white">{t('facility.title')}</h1>
            <p className="text-slate-400 text-sm mt-1">{t('facility.subtitle')}</p>
          </div>

          <div className="bg-white/[0.03] border border-white/[0.08] rounded-2xl p-6 space-y-4">
            <div>
              <label className="block text-sm text-slate-300 mb-2">
                {t('facility.nameLabel')} <span className="text-red-400">*</span>
              </label>
              <input
                name="name"
                value={form.name}
                onChange={handleChange}
                placeholder={t('facility.namePlaceholder')}
                className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white text-sm focus:outline-none focus:border-violet-500/50"
              />
            </div>

            <div>
              <label className="block text-sm text-slate-300 mb-2">
                {t('facility.typeLabel')} <span className="text-red-400">*</span>
              </label>
              <select
                name="type"
                value={form.type}
                onChange={handleChange}
                className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white text-sm focus:outline-none focus:border-violet-500/50"
              >
                <option value="" className="bg-slate-900">{t('facility.typePlaceholder')}</option>
                {FACILITY_TYPE_KEYS.map((key) => (
                  <option key={key} value={key} className="bg-slate-900">
                    {t(`facility.types.${key}`)}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-sm text-slate-300 mb-2">
                {t('common.phoneLabel')} <span className="text-red-400">*</span>
              </label>
              <input
                name="phone"
                value={form.phone}
                onChange={handleChange}
                placeholder={t('facility.phonePlaceholder')}
                dir="ltr"
                className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white text-sm focus:outline-none focus:border-violet-500/50"
              />
            </div>

            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-sm text-slate-300 mb-2">
                  {t('facility.licenseNumberLabel')} <span className="text-red-400">*</span>
                </label>
                <input
                  name="licenseNumber"
                  value={form.licenseNumber}
                  onChange={handleChange}
                  placeholder={t('facility.licenseNumberPlaceholder')}
                  dir="ltr"
                  className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white text-sm focus:outline-none focus:border-violet-500/50"
                />
              </div>
              <div>
                <label className="block text-sm text-slate-300 mb-2">
                  {t('facility.licenseExpiryLabel')}
                </label>
                <input
                  type="date"
                  name="licenseExpiryDate"
                  value={form.licenseExpiryDate}
                  onChange={handleChange}
                  dir="ltr"
                  className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white text-sm focus:outline-none focus:border-violet-500/50"
                />
              </div>
            </div>

            <CountryCitySelect
              country={form.country}
              city={form.city}
              onCountryChange={(country) => setForm((prev) => ({ ...prev, country, city: '' }))}
              onCityChange={(city) => setForm((prev) => ({ ...prev, city }))}
              inputClassName="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white text-sm focus:outline-none focus:border-violet-500/50"
              labelClassName="block text-sm text-slate-300 mb-2"
            />

            <div>
              <label className="block text-sm text-slate-300 mb-2">{t('facility.addressLabel')}</label>
              <input
                name="address"
                value={form.address}
                onChange={handleChange}
                placeholder={t('facility.addressPlaceholder')}
                className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white text-sm focus:outline-none focus:border-violet-500/50"
              />
            </div>

            <div>
              <label className="block text-sm text-slate-300 mb-2">{t('facility.descriptionLabel')}</label>
              <textarea
                name="description"
                value={form.description}
                onChange={handleChange}
                placeholder={t('facility.descriptionPlaceholder')}
                rows={3}
                className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white text-sm focus:outline-none focus:border-violet-500/50 resize-none"
              />
            </div>

            <div className="bg-amber-500/10 border border-amber-500/20 rounded-xl p-3">
              <p className="text-amber-400 text-xs">{t('facility.reviewNotice')}</p>
            </div>

            {error && (
              <div className="px-4 py-3 rounded-xl bg-red-500/10 border border-red-500/20 text-red-400 text-sm">
                {error}
              </div>
            )}

            <button
              type="button"
              onClick={handleSubmit}
              disabled={isLoading}
              className="w-full bg-gradient-to-r from-violet-500 to-purple-600 hover:from-violet-400 hover:to-purple-500 disabled:opacity-50 text-white font-semibold py-3 rounded-xl transition-all"
            >
              {isLoading
                ? t('common.submitting')
                : dir === 'rtl'
                  ? `${t('common.submitRequest')} ←`
                  : `${t('common.submitRequest')} →`}
            </button>
          </div>
        </div>
      </div>
    </>
  )
}
