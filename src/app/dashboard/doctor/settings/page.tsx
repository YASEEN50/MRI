'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { Role } from '@prisma/client'
import DoctorSubpageLayout from '@/components/doctor/DoctorSubpageLayout'
import { CountryCitySelect } from '@/components/geo/CountryCitySelect'
import { useRequireAuth } from '@/hooks/useRequireAuth'
import { useAppLocale } from '@/hooks/useAppLocale'

const LANGUAGE_OPTIONS = [
  { code: 'ar', labelAr: 'العربية', labelEn: 'Arabic' },
  { code: 'en', labelAr: 'الإنجليزية', labelEn: 'English' },
  { code: 'fr', labelAr: 'الفرنسية', labelEn: 'French' },
  { code: 'de', labelAr: 'الألمانية', labelEn: 'German' },
  { code: 'tr', labelAr: 'التركية', labelEn: 'Turkish' },
]

export default function DoctorSettingsPage() {
  const { isLoading: authLoading } = useRequireAuth({ roles: [Role.DOCTOR] })
  const { locale } = useAppLocale()
  const isAr = locale === 'ar'

  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null)

  const [fullName, setFullName] = useState('')
  const [specialization, setSpecialization] = useState('')
  const [subSpecialization, setSubSpecialization] = useState('')
  const [yearsOfExperience, setYearsOfExperience] = useState('0')
  const [phone, setPhone] = useState('')
  const [bio, setBio] = useState('')
  const [languages, setLanguages] = useState<string[]>(['ar'])
  const [country, setCountry] = useState('SA')
  const [city, setCity] = useState('')
  const [address, setAddress] = useState('')
  const [consultationFee, setConsultationFee] = useState('')

  useEffect(() => {
    if (authLoading) return
    let active = true
    ;(async () => {
      try {
        const res = await fetch('/api/doctor/settings')
        const json = await res.json()
        if (!active) return
        if (json.success && json.data) {
          const d = json.data
          setFullName(`${d.firstName ?? ''} ${d.lastName ?? ''}`.trim())
          setSpecialization(d.specialization ?? '')
          setSubSpecialization(d.subSpecialization ?? '')
          setYearsOfExperience(String(d.yearsOfExperience ?? 0))
          setPhone(d.phone ?? '')
          setBio(d.bio ?? '')
          setLanguages(Array.isArray(d.languages) && d.languages.length > 0 ? d.languages : ['ar'])
          setCountry(d.country ?? 'SA')
          setCity(d.city ?? '')
          setAddress(d.address ?? '')
          setConsultationFee(d.consultationFee != null ? String(d.consultationFee) : '')
        }
      } catch {
        if (active) {
          setNotice({ type: 'error', text: isAr ? 'تعذر تحميل البيانات' : 'Failed to load settings' })
        }
      } finally {
        if (active) setLoading(false)
      }
    })()
    return () => {
      active = false
    }
  }, [authLoading, isAr])

  const handleCountryChange = useCallback((code: string) => {
    setCountry(code)
  }, [])

  const handleCityChange = useCallback((name: string) => {
    setCity(name)
  }, [])

  function toggleLang(code: string) {
    setLanguages(prev => {
      if (prev.includes(code)) {
        return prev.length > 1 ? prev.filter(l => l !== code) : prev
      }
      return [...prev, code]
    })
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault()
    if (!country.trim() || !city.trim()) {
      setNotice({
        type: 'error',
        text: isAr ? 'يرجى اختيار الدولة والمدينة' : 'Please select country and city',
      })
      return
    }
    setSaving(true)
    setNotice(null)
    try {
      const feeNum = consultationFee.trim() ? parseFloat(consultationFee) : null
      const res = await fetch('/api/doctor/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          specialization: specialization.trim(),
          subSpecialization: subSpecialization.trim() || null,
          yearsOfExperience: Math.max(0, parseInt(yearsOfExperience || '0', 10) || 0),
          phone: phone.trim() || null,
          bio: bio.trim() || null,
          languages,
          country,
          city: city.trim(),
          address: address.trim() || null,
          consultationFee: feeNum && feeNum > 0 ? feeNum : null,
        }),
      })
      const json = await res.json()
      if (res.ok && json.success) {
        setNotice({
          type: 'success',
          text: isAr
            ? 'تم حفظ إعدادات العيادة والموقع — ستظهر مباشرة على الخريطة والوصفات ✅'
            : 'Clinic & location settings saved successfully ✅',
        })
      } else {
        setNotice({
          type: 'error',
          text: json.error?.message || (isAr ? 'فشل حفظ التغييرات' : 'Failed to save changes'),
        })
      }
    } catch {
      setNotice({
        type: 'error',
        text: isAr ? 'حدث خطأ في الاتصال' : 'Connection error',
      })
    } finally {
      setSaving(false)
    }
  }

  if (authLoading || loading) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center">
        <div className="animate-spin w-8 h-8 border-2 border-emerald-500 border-t-transparent rounded-full" />
      </div>
    )
  }

  return (
    <DoctorSubpageLayout
      title={isAr ? 'إعدادات العيادة والموقع 🏥' : 'Clinic & Location Settings 🏥'}
      subtitle={
        fullName
          ? `${fullName} — ${isAr ? 'البيانات تظهر في خريطة الأطباء وترويسة الوصفة الطبية' : 'Used on Doctors Map and prescription headers'}`
          : undefined
      }
      maxWidth="4xl"
    >
      {notice && (
        <div
          className={`mb-6 px-4 py-3 rounded-xl text-sm border ${
            notice.type === 'success'
              ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-300'
              : 'bg-red-500/10 border-red-500/25 text-red-300'
          }`}
        >
          {notice.text}
        </div>
      )}

      <form onSubmit={handleSave} className="space-y-6">
        <div className="bg-white/[0.03] border border-white/[0.08] rounded-2xl p-6 space-y-4">
          <h2 className="text-white font-semibold text-base">
            {isAr ? 'التخصص والبيانات المهنية' : 'Specialty & Professional Info'}
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm text-slate-300 mb-2">
                {isAr ? 'التخصص الرئيسي' : 'Primary Specialty'} *
              </label>
              <input
                type="text"
                required
                value={specialization}
                onChange={e => setSpecialization(e.target.value)}
                className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white text-sm focus:outline-none focus:border-emerald-500/50"
              />
            </div>
            <div>
              <label className="block text-sm text-slate-300 mb-2">
                {isAr ? 'التخصص الفرعي' : 'Sub-specialty'}
              </label>
              <input
                type="text"
                value={subSpecialization}
                onChange={e => setSubSpecialization(e.target.value)}
                className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white text-sm focus:outline-none focus:border-emerald-500/50"
              />
            </div>
            <div>
              <label className="block text-sm text-slate-300 mb-2">
                {isAr ? 'سنوات الخبرة' : 'Years of Experience'}
              </label>
              <input
                type="number"
                min="0"
                max="70"
                value={yearsOfExperience}
                onChange={e => setYearsOfExperience(e.target.value)}
                className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white text-sm focus:outline-none focus:border-emerald-500/50"
                dir="ltr"
              />
            </div>
            <div>
              <label className="block text-sm text-slate-300 mb-2">
                {isAr ? 'رقم هاتف العيادة' : 'Clinic Phone'}
              </label>
              <input
                type="tel"
                value={phone}
                onChange={e => setPhone(e.target.value)}
                placeholder="+966 5X XXX XXXX"
                className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white text-sm focus:outline-none focus:border-emerald-500/50"
                dir="ltr"
              />
            </div>
          </div>

          <div>
            <label className="block text-sm text-slate-300 mb-2">
              {isAr ? 'نبذة تعريفية للطبيب' : 'Doctor Bio'}
            </label>
            <textarea
              rows={3}
              value={bio}
              onChange={e => setBio(e.target.value)}
              placeholder={isAr ? 'اكتب نبذة مختصرة عن خبرتك وطريقة متابعة المرضى...' : 'Brief clinical background...'}
              className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white text-sm focus:outline-none focus:border-emerald-500/50"
            />
          </div>

          <div>
            <label className="block text-sm text-slate-300 mb-2">
              {isAr ? 'لغات الاستشارة' : 'Consultation Languages'}
            </label>
            <div className="flex flex-wrap gap-2">
              {LANGUAGE_OPTIONS.map(opt => {
                const active = languages.includes(opt.code)
                return (
                  <button
                    key={opt.code}
                    type="button"
                    onClick={() => toggleLang(opt.code)}
                    className={`px-3.5 py-2 rounded-xl text-xs font-medium border transition-all ${
                      active
                        ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                        : 'bg-white/5 border-white/10 text-slate-400 hover:text-white'
                    }`}
                  >
                    {isAr ? opt.labelAr : opt.labelEn}
                  </button>
                )
              })}
            </div>
          </div>
        </div>

        <div className="bg-white/[0.03] border border-white/[0.08] rounded-2xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-white font-semibold text-base">
                {isAr ? 'الموقع الجغرافي وعنوان العيادة 📍' : 'Clinic Location & Address 📍'}
              </h2>
              <p className="text-slate-400 text-xs mt-1">
                {isAr
                  ? 'يحدد موقعك على خريطة الأطباء ويُطبع تلقائياً على الوصفات والتقارير الطبية.'
                  : 'Determines your pin on Doctors Map and clinic header on prescriptions.'}
              </p>
            </div>
            <Link
              href="/doctors-map"
              className="text-xs px-3 py-1.5 rounded-lg bg-sky-500/10 border border-sky-500/25 text-sky-300 hover:bg-sky-500/20"
            >
              🗺️ {isAr ? 'معاينة خريطة الأطباء' : 'View Doctors Map'}
            </Link>
          </div>

          <CountryCitySelect
            country={country}
            city={city}
            onCountryChange={handleCountryChange}
            onCityChange={handleCityChange}
            required
          />

          <div>
            <label className="block text-sm text-slate-300 mb-2">
              {isAr ? 'العنوان التفصيلي للعيادة (الحي / الشارع / المبنى)' : 'Street / Clinic Address'}
            </label>
            <input
              type="text"
              value={address}
              onChange={e => setAddress(e.target.value)}
              placeholder={isAr ? 'مثال: حي العليا — طريق الملك فهد — مبنى 12' : 'Clinic street address'}
              className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white text-sm focus:outline-none focus:border-emerald-500/50"
            />
          </div>

          <div>
            <label className="block text-sm text-slate-300 mb-2">
              {isAr ? 'رسوم الكشف الافتراضية (π Pi)' : 'Default Consultation Fee (π Pi)'}
            </label>
            <div className="flex items-center gap-3">
              <input
                type="number"
                min="0.0001"
                step="0.0001"
                value={consultationFee}
                onChange={e => setConsultationFee(e.target.value)}
                placeholder="5"
                className="flex-1 bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white text-sm focus:outline-none focus:border-emerald-500/50"
                dir="ltr"
              />
              <span className="text-purple-300 text-sm font-semibold">π</span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap gap-3">
          <button
            type="submit"
            disabled={saving}
            className="flex-1 min-w-[200px] py-3 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-400 text-white font-semibold text-sm disabled:opacity-50 transition-all"
          >
            {saving
              ? isAr ? 'جاري الحفظ...' : 'Saving...'
              : isAr ? 'حفظ إعدادات العيادة والموقع' : 'Save Clinic Settings'}
          </button>
          <Link
            href="/dashboard/doctor/payment-settings"
            className="px-5 py-3 rounded-xl border border-white/10 text-slate-300 hover:text-white hover:bg-white/5 text-sm font-medium text-center"
          >
            💳 {isAr ? 'سياسة الدفع' : 'Payment Policy'}
          </Link>
          <Link
            href="/dashboard/doctor"
            className="px-5 py-3 rounded-xl border border-white/10 text-slate-300 hover:text-white hover:bg-white/5 text-sm font-medium text-center"
          >
            ← {isAr ? 'لوحة الطبيب' : 'Doctor Hub'}
          </Link>
        </div>
      </form>
    </DoctorSubpageLayout>
  )
}
