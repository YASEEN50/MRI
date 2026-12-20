'use client'
// src/app/onboarding/doctor/page.tsx

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useSession } from 'next-auth/react'
import { useTranslations } from 'next-intl'
import CountrySelect, { CountryCitySelect } from '@/components/geo/CountryCitySelect'
import AppBackBar from '@/components/common/AppBackBar'
import { useAppLocale } from '@/hooks/useAppLocale'

const SPECIALIZATION_ITEMS = [
  { value: 'طب القلب والأوعية الدموية', key: 'cardiology' },
  { value: 'طب الأطفال', key: 'pediatrics' },
  { value: 'طب العيون', key: 'ophthalmology' },
  { value: 'طب الأسنان', key: 'dentistry' },
  { value: 'الجراحة العامة', key: 'generalSurgery' },
  { value: 'طب النساء والتوليد', key: 'obgyn' },
  { value: 'طب الأعصاب', key: 'neurology' },
  { value: 'الطب الباطني', key: 'internalMedicine' },
  { value: 'طب العظام والمفاصل', key: 'orthopedics' },
  { value: 'طب الجلدية', key: 'dermatology' },
  { value: 'طب الأنف والأذن والحنجرة', key: 'ent' },
  { value: 'طب المسالك البولية', key: 'urology' },
  { value: 'طب الأورام', key: 'oncology' },
  { value: 'طب الطوارئ', key: 'emergency' },
  { value: 'الطب النفسي', key: 'psychiatry' },
  { value: 'طب الغدد الصماء', key: 'endocrinology' },
  { value: 'طب الكلى', key: 'nephrology' },
  { value: 'طب الجهاز الهضمي', key: 'gastroenterology' },
  { value: 'طب الرئة والصدر', key: 'pulmonology' },
  { value: 'الطب العام', key: 'generalMedicine' },
  { value: 'طب الأسرة', key: 'familyMedicine' },
  { value: 'التخدير والإنعاش', key: 'anesthesiology' },
  { value: 'طب الأشعة', key: 'radiology' },
] as const

const CREDENTIAL_LEVELS = [
  'BACHELOR',
  'MASTER',
  'PHD',
  'DIPLOMA',
  'BOARD',
  'FELLOWSHIP',
] as const

const STEP_KEYS = ['personal', 'professional', 'credentials', 'review'] as const

interface Credential {
  title: string
  institution: string
  country: string
  year: string
  level: string
}

export default function DoctorOnboardingPage() {
  const router = useRouter()
  const { dir } = useAppLocale()
  const t = useTranslations('onboarding')
  const { update } = useSession()

  const [step, setStep] = useState(0)
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState('')

  const [personal, setPersonal] = useState({
    firstName: '',
    lastName: '',
    phone: '',
    gender: '',
    country: 'SA',
    city: '',
    bio: '',
  })

  const [professional, setProfessional] = useState({
    specialization: '',
    subSpecialization: '',
    licenseNumber: '',
    yearsOfExperience: '',
    consultationFee: '',
  })

  const [credentials, setCredentials] = useState<Credential[]>([
    {
      title: '',
      institution: '',
      country: 'SA',
      year: String(new Date().getFullYear()),
      level: 'BACHELOR',
    },
  ])

  function addCredential() {
    setCredentials((p) => [
      ...p,
      {
        title: '',
        institution: '',
        country: 'SA',
        year: String(new Date().getFullYear()),
        level: 'BACHELOR',
      },
    ])
  }

  function removeCredential(i: number) {
    setCredentials((p) => p.filter((_, idx) => idx !== i))
  }

  function updateCredential(i: number, field: string, value: string) {
    setCredentials((p) => p.map((c, idx) => (idx === i ? { ...c, [field]: value } : c)))
  }

  function validateStep(): boolean {
    setError('')
    if (step === 0) {
      if (!personal.firstName) {
        setError(t('doctor.errors.firstNameRequired'))
        return false
      }
      if (!personal.phone) {
        setError(t('doctor.errors.phoneRequired'))
        return false
      }
      if (!personal.gender) {
        setError(t('doctor.errors.genderRequired'))
        return false
      }
    }
    if (step === 1) {
      if (!professional.specialization) {
        setError(t('doctor.errors.specializationRequired'))
        return false
      }
      if (!professional.licenseNumber) {
        setError(t('doctor.errors.licenseRequired'))
        return false
      }
    }
    if (step === 2) {
      const empty = credentials.find((c) => !c.title || !c.institution)
      if (empty) {
        setError(t('doctor.errors.credentialsIncomplete'))
        return false
      }
    }
    return true
  }

  function nextStep() {
    if (validateStep()) setStep((s) => s + 1)
  }

  async function handleSubmit() {
    if (!validateStep()) return
    setIsLoading(true)
    setError('')
    try {
      const res = await fetch('/api/onboarding/doctor', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          firstName: personal.firstName,
          lastName: personal.lastName,
          phone: personal.phone,
          gender: personal.gender,
          city: personal.city,
          country: personal.country,
          bio: personal.bio,
          specialization: professional.specialization,
          subSpecialization: professional.subSpecialization,
          licenseNumber: professional.licenseNumber,
          yearsOfExperience: professional.yearsOfExperience
            ? parseInt(professional.yearsOfExperience)
            : 0,
          consultationFee: professional.consultationFee
            ? parseFloat(professional.consultationFee)
            : undefined,
          credentials: credentials.filter((c) => c.title && c.institution),
        }),
      })
      const data = await res.json()
      if (!res.ok || data.data?.error) {
        setError(data.error?.message || data.data?.message || t('common.errorGeneric'))
        return
      }
      await update({ isProfileComplete: true })
      router.push('/profile?tab=info')
    } catch {
      setError(t('common.errorConnection'))
    } finally {
      setIsLoading(false)
    }
  }

  const matchedSpec = SPECIALIZATION_ITEMS.find((s) => s.value === professional.specialization)
  const displayedSpec = matchedSpec
    ? t(`doctor.specializations.${matchedSpec.key}`)
    : professional.specialization

  const inputCls =
    'w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white text-sm focus:outline-none focus:border-blue-500/50 transition-all'
  const labelCls = 'block text-sm text-slate-300 mb-2'

  return (
    <>
      <AppBackBar />
      <div className="min-h-screen bg-[#0a0f1e] flex items-center justify-center p-4" dir={dir}>
        <div
          className="fixed inset-0 opacity-30"
          style={{
            backgroundImage:
              'radial-gradient(circle at 20% 50%, rgba(59,130,246,0.1) 0%, transparent 50%),' +
              'radial-gradient(circle at 80% 20%, rgba(16,185,129,0.08) 0%, transparent 50%)',
          }}
        />

        <div className="relative w-full max-w-xl">
          <div className="text-center mb-8">
            <div className="text-4xl mb-3">👨‍⚕️</div>
            <h1 className="text-2xl font-bold text-white">{t('doctor.title')}</h1>
            <p className="text-slate-400 text-sm mt-1">{t('doctor.subtitle')}</p>
          </div>

          <div className="flex items-center mb-8">
            {STEP_KEYS.map((key, i) => (
              <div key={key} className="flex-1 flex flex-col items-center">
                <div className="flex items-center w-full">
                  {i > 0 && (
                    <div
                      className="flex-1 h-0.5 transition-all"
                      style={{ background: i <= step ? '#3b82f6' : 'rgba(255,255,255,0.1)' }}
                    />
                  )}
                  <div
                    className="w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold flex-shrink-0 transition-all"
                    style={{
                      background:
                        i < step ? '#10b981' : i === step ? '#3b82f6' : 'rgba(255,255,255,0.1)',
                      color: i <= step ? 'white' : '#64748b',
                      border: i === step ? '2px solid rgba(59,130,246,0.5)' : 'none',
                    }}
                  >
                    {i < step ? '✓' : i + 1}
                  </div>
                  {i < STEP_KEYS.length - 1 && (
                    <div
                      className="flex-1 h-0.5 transition-all"
                      style={{ background: i < step ? '#3b82f6' : 'rgba(255,255,255,0.1)' }}
                    />
                  )}
                </div>
                <span
                  className="text-xs mt-1.5 text-center"
                  style={{ color: i === step ? '#60a5fa' : '#475569' }}
                >
                  {t(`doctor.steps.${key}`)}
                </span>
              </div>
            ))}
          </div>

          <div className="bg-white/[0.03] border border-white/[0.08] rounded-2xl p-6">
            {step === 0 && (
              <div className="space-y-4">
                <h2 className="text-white font-semibold mb-4 flex items-center gap-2">
                  <span className="w-1 h-5 rounded-full bg-blue-500 inline-block" />
                  {t('doctor.personalSection')}
                </h2>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className={labelCls}>
                      {t('doctor.firstNameLabel')} <span className="text-red-400">*</span>
                    </label>
                    <input
                      value={personal.firstName}
                      onChange={(e) => setPersonal((p) => ({ ...p, firstName: e.target.value }))}
                      placeholder={t('doctor.firstNamePlaceholder')}
                      className={inputCls}
                    />
                  </div>
                  <div>
                    <label className={labelCls}>{t('doctor.lastNameLabel')}</label>
                    <input
                      value={personal.lastName}
                      onChange={(e) => setPersonal((p) => ({ ...p, lastName: e.target.value }))}
                      placeholder={t('doctor.lastNamePlaceholder')}
                      className={inputCls}
                    />
                  </div>
                </div>
                <div className="grid grid-cols-1 gap-4">
                  <div>
                    <label className={labelCls}>
                      {t('common.genderLabel')} <span className="text-red-400">*</span>
                    </label>
                    <select
                      value={personal.gender}
                      onChange={(e) => setPersonal((p) => ({ ...p, gender: e.target.value }))}
                      className={inputCls}
                    >
                      <option value="" className="bg-slate-900">{t('common.genderSelect')}</option>
                      <option value="MALE" className="bg-slate-900">{t('common.genderMale')}</option>
                      <option value="FEMALE" className="bg-slate-900">{t('common.genderFemale')}</option>
                    </select>
                  </div>
                  <CountryCitySelect
                    country={personal.country}
                    city={personal.city}
                    onCountryChange={(code) => setPersonal((p) => ({ ...p, country: code, city: '' }))}
                    onCityChange={(city) => setPersonal((p) => ({ ...p, city }))}
                    inputClassName={inputCls}
                    labelClassName={labelCls}
                  />
                </div>
                <div>
                  <label className={labelCls}>
                    {t('common.phoneLabel')} <span className="text-red-400">*</span>
                  </label>
                  <input
                    value={personal.phone}
                    onChange={(e) => setPersonal((p) => ({ ...p, phone: e.target.value }))}
                    placeholder={t('common.phonePlaceholder')}
                    dir="ltr"
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className={labelCls}>{t('doctor.bioLabel')}</label>
                  <textarea
                    value={personal.bio}
                    onChange={(e) => setPersonal((p) => ({ ...p, bio: e.target.value }))}
                    placeholder={t('doctor.bioPlaceholder')}
                    rows={3}
                    className={inputCls + ' resize-none'}
                  />
                </div>
              </div>
            )}

            {step === 1 && (
              <div className="space-y-4">
                <h2 className="text-white font-semibold mb-4 flex items-center gap-2">
                  <span className="w-1 h-5 rounded-full bg-blue-500 inline-block" />
                  {t('doctor.professionalSection')}
                </h2>
                <div>
                  <label className={labelCls}>
                    {t('doctor.specializationLabel')} <span className="text-red-400">*</span>
                  </label>
                  <select
                    value={professional.specialization}
                    onChange={(e) =>
                      setProfessional((p) => ({ ...p, specialization: e.target.value }))
                    }
                    className={inputCls}
                  >
                    <option value="" className="bg-slate-900">
                      {t('doctor.specializationPlaceholder')}
                    </option>
                    {SPECIALIZATION_ITEMS.map((item) => (
                      <option key={item.key} value={item.value} className="bg-slate-900">
                        {t(`doctor.specializations.${item.key}`)}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className={labelCls}>{t('doctor.subSpecializationLabel')}</label>
                  <input
                    value={professional.subSpecialization}
                    onChange={(e) =>
                      setProfessional((p) => ({ ...p, subSpecialization: e.target.value }))
                    }
                    placeholder={t('doctor.subSpecializationPlaceholder')}
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className={labelCls}>
                    {t('doctor.licenseNumberLabel')} <span className="text-red-400">*</span>
                  </label>
                  <input
                    value={professional.licenseNumber}
                    onChange={(e) =>
                      setProfessional((p) => ({ ...p, licenseNumber: e.target.value }))
                    }
                    placeholder={t('doctor.licenseNumberPlaceholder')}
                    dir="ltr"
                    className={inputCls}
                  />
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className={labelCls}>{t('doctor.yearsOfExperienceLabel')}</label>
                    <input
                      type="number"
                      min="0"
                      max="60"
                      value={professional.yearsOfExperience}
                      onChange={(e) =>
                        setProfessional((p) => ({ ...p, yearsOfExperience: e.target.value }))
                      }
                      placeholder="0"
                      className={inputCls}
                    />
                  </div>
                  <div>
                    <label className={labelCls}>{t('doctor.consultationFeeLabel')}</label>
                    <input
                      type="number"
                      min="0"
                      value={professional.consultationFee}
                      onChange={(e) =>
                        setProfessional((p) => ({ ...p, consultationFee: e.target.value }))
                      }
                      placeholder="200"
                      className={inputCls}
                    />
                  </div>
                </div>
              </div>
            )}

            {step === 2 && (
              <div className="space-y-4">
                <div className="flex items-center justify-between mb-2">
                  <h2 className="text-white font-semibold flex items-center gap-2">
                    <span className="w-1 h-5 rounded-full bg-blue-500 inline-block" />
                    {t('doctor.credentialsSection')}
                  </h2>
                  <button
                    type="button"
                    onClick={addCredential}
                    className="text-xs px-3 py-1.5 rounded-lg transition-all"
                    style={{
                      background: 'rgba(59,130,246,0.15)',
                      color: '#60a5fa',
                      border: '1px solid rgba(59,130,246,0.25)',
                    }}
                  >
                    {t('doctor.addCredential')}
                  </button>
                </div>
                <p className="text-slate-400 text-xs mb-4">
                  {t('doctor.credentialsHintBefore')}{' '}
                  <strong className="text-accent">{t('doctor.credentialsHintHighlight')}</strong>{' '}
                  {t('doctor.credentialsHintAfter')}
                </p>

                {credentials.map((c, i) => (
                  <div
                    key={i}
                    className="rounded-xl p-4 space-y-3"
                    style={{
                      background: 'rgba(255,255,255,0.03)',
                      border: '1px solid rgba(255,255,255,0.08)',
                    }}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-blue-400 text-sm font-medium">
                        {t('doctor.credentialItem', { index: i + 1 })}
                      </span>
                      {credentials.length > 1 && (
                        <button
                          type="button"
                          onClick={() => removeCredential(i)}
                          className="text-red-400/60 hover:text-red-400 text-xs transition-colors"
                        >
                          {t('doctor.removeCredential')}
                        </button>
                      )}
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="text-xs text-slate-400 mb-1 block">
                          {t('doctor.credTitleLabel')} <span className="text-red-400">*</span>
                        </label>
                        <input
                          value={c.title}
                          onChange={(e) => updateCredential(i, 'title', e.target.value)}
                          placeholder={t('doctor.credTitlePlaceholder')}
                          className="w-full bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-white text-sm focus:outline-none focus:border-blue-500/50"
                        />
                      </div>
                      <div>
                        <label className="text-xs text-slate-400 mb-1 block">
                          {t('doctor.credLevelLabel')}
                        </label>
                        <select
                          value={c.level}
                          onChange={(e) => updateCredential(i, 'level', e.target.value)}
                          className="w-full bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-white text-sm focus:outline-none"
                        >
                          {CREDENTIAL_LEVELS.map((lvl) => (
                            <option key={lvl} value={lvl} className="bg-slate-900">
                              {t(`doctor.levels.${lvl}`)}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                    <div>
                      <label className="text-xs text-slate-400 mb-1 block">
                        {t('doctor.credInstitutionLabel')} <span className="text-red-400">*</span>
                      </label>
                      <input
                        value={c.institution}
                        onChange={(e) => updateCredential(i, 'institution', e.target.value)}
                        placeholder={t('doctor.credInstitutionPlaceholder')}
                        className="w-full bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-white text-sm focus:outline-none focus:border-blue-500/50"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <CountrySelect
                          country={c.country}
                          onCountryChange={(v) => updateCredential(i, 'country', v)}
                          labelClassName="text-xs text-slate-400 mb-1 block"
                          inputClassName="w-full bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-white text-sm focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="text-xs text-slate-400 mb-1 block">
                          {t('doctor.credYearLabel')}
                        </label>
                        <input
                          type="number"
                          value={c.year}
                          onChange={(e) => updateCredential(i, 'year', e.target.value)}
                          min="1970"
                          max={new Date().getFullYear()}
                          className="w-full bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-white text-sm focus:outline-none"
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {step === 3 && (
              <div className="space-y-4">
                <h2 className="text-white font-semibold mb-4 flex items-center gap-2">
                  <span className="w-1 h-5 rounded-full bg-emerald-500 inline-block" />
                  {t('doctor.reviewSection')}
                </h2>

                {[
                  {
                    id: 'personal',
                    title: t('doctor.summaryPersonal'),
                    items: [
                      {
                        id: 'name',
                        label: t('doctor.summaryName'),
                        value: `${personal.firstName} ${personal.lastName}`.trim(),
                      },
                      {
                        id: 'gender',
                        label: t('doctor.summaryGender'),
                        value:
                          personal.gender === 'MALE'
                            ? t('common.genderMale')
                            : t('common.genderFemale'),
                      },
                      { id: 'phone', label: t('doctor.summaryPhone'), value: personal.phone },
                      { id: 'city', label: t('doctor.summaryCity'), value: personal.city || '—' },
                      {
                        id: 'country',
                        label: t('doctor.summaryCountry'),
                        value: personal.country || '—',
                      },
                    ],
                  },
                  {
                    id: 'professional',
                    title: t('doctor.summaryProfessional'),
                    items: [
                      {
                        id: 'specialization',
                        label: t('doctor.summarySpecialization'),
                        value: displayedSpec,
                      },
                      {
                        id: 'subSpecialization',
                        label: t('doctor.summarySubSpecialization'),
                        value: professional.subSpecialization || '—',
                      },
                      {
                        id: 'license',
                        label: t('doctor.summaryLicense'),
                        value: professional.licenseNumber,
                      },
                      {
                        id: 'experience',
                        label: t('doctor.summaryExperience'),
                        value: professional.yearsOfExperience || '0',
                      },
                      {
                        id: 'fee',
                        label: t('doctor.summaryFee'),
                        value: professional.consultationFee
                          ? `${professional.consultationFee} π`
                          : '—',
                      },
                    ],
                  },
                ].map((section) => (
                  <div
                    key={section.id}
                    className="rounded-xl p-4"
                    style={{
                      background: 'rgba(255,255,255,0.03)',
                      border: '1px solid rgba(255,255,255,0.08)',
                    }}
                  >
                    <p className="text-blue-400 text-sm font-medium mb-3">{section.title}</p>
                    <div className="space-y-2">
                      {section.items.map((item) => (
                        <div key={item.id} className="flex justify-between gap-2">
                          <span className="text-slate-400 text-sm">{item.label}</span>
                          <span className="text-white text-sm">{item.value}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}

                <div
                  className="rounded-xl p-4"
                  style={{
                    background: 'rgba(255,255,255,0.03)',
                    border: '1px solid rgba(255,255,255,0.08)',
                  }}
                >
                  <p className="text-blue-400 text-sm font-medium mb-2">
                    {t('doctor.summaryCredentialsCount', {
                      count: credentials.filter((c) => c.title).length,
                    })}
                  </p>
                  {credentials
                    .filter((c) => c.title)
                    .map((c, i) => (
                      <div key={i} className="text-sm text-slate-300 py-1">
                        🎓 {c.title} — {c.institution} ({c.year})
                      </div>
                    ))}
                </div>

                <div
                  className="rounded-xl p-4"
                  style={{
                    background: 'rgba(245,158,11,0.08)',
                    border: '1px solid rgba(245,158,11,0.2)',
                  }}
                >
                  <p className="text-amber-400 text-xs">{t('doctor.postSubmitNotice')}</p>
                </div>
              </div>
            )}

            {error && (
              <div
                className="mt-4 px-4 py-3 rounded-xl text-sm"
                style={{
                  background: 'rgba(239,68,68,0.1)',
                  border: '1px solid rgba(239,68,68,0.2)',
                  color: '#f87171',
                }}
              >
                {error}
              </div>
            )}

            <div className="flex gap-3 mt-6">
              {step > 0 && (
                <button
                  type="button"
                  onClick={() => setStep((s) => s - 1)}
                  className="flex-1 py-3 rounded-xl text-sm font-medium transition-all"
                  style={{
                    background: 'rgba(255,255,255,0.05)',
                    border: '1px solid rgba(255,255,255,0.1)',
                    color: '#94a3b8',
                  }}
                >
                  {dir === 'rtl' ? `→ ${t('doctor.prevBtn')}` : `← ${t('doctor.prevBtn')}`}
                </button>
              )}
              {step < 3 ? (
                <button
                  type="button"
                  onClick={nextStep}
                  className="flex-1 py-3 rounded-xl text-white font-semibold text-sm transition-all"
                  style={{ background: 'linear-gradient(135deg,#3b82f6,#6366f1)' }}
                >
                  {dir === 'rtl' ? `${t('doctor.nextBtn')} ←` : `${t('doctor.nextBtn')} →`}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleSubmit}
                  disabled={isLoading}
                  className="flex-1 py-3 rounded-xl text-white font-semibold text-sm transition-all disabled:opacity-50"
                  style={{ background: 'linear-gradient(135deg,#10b981,#0891b2)' }}
                >
                  {isLoading ? t('common.submitting') : t('doctor.submitBtn')}
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </>
  )
}
