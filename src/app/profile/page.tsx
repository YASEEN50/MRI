'use client'
// src/app/profile/page.tsx

import SettingsTab from '@/components/profile/SettingsTab'
import DoctorDocumentsSidebar from '@/components/profile/DoctorDocumentsSidebar'
import { useSession } from 'next-auth/react'
import { useRouter } from 'next/navigation'
import { useEffect, useState, useRef, useCallback } from 'react'
import { useTranslations } from 'next-intl'
import Navbar from '@/components/common/Navbar'
import CopyableText from '@/components/common/CopyableText'
import Link from 'next/link'
import Image from 'next/image'
import { CountryCitySelect } from '@/components/geo/CountryCitySelect'
import { useAppLocale } from '@/hooks/useAppLocale'

const HEALTH_STATUS_META = [
  { key: 'GOOD',        icon: '💚', color: 'text-emerald-400',  bg: 'bg-emerald-500/10 border-emerald-500/20' },
  { key: 'MONITORING',  icon: '🟡', color: 'text-amber-400',    bg: 'bg-amber-500/10 border-amber-500/20' },
  { key: 'SICK',        icon: '🔴', color: 'text-red-400',      bg: 'bg-red-500/10 border-red-500/20' },
  { key: 'RECOVERING',  icon: '🔵', color: 'text-blue-400',     bg: 'bg-blue-500/10 border-blue-500/20' },
  { key: 'CHRONIC',     icon: '🟠', color: 'text-orange-400',   bg: 'bg-orange-500/10 border-orange-500/20' },
  { key: 'PREGNANT',    icon: '🤱', color: 'text-pink-400',     bg: 'bg-pink-500/10 border-pink-500/20' },
  { key: 'ELDERLY',     icon: '👴', color: 'text-purple-400',   bg: 'bg-purple-500/10 border-purple-500/20' },
  { key: 'UNSPECIFIED', icon: '⚪', color: 'text-slate-400',    bg: 'bg-slate-500/10 border-slate-500/20' },
] as const

const SPEC_KEY_MAP: Record<string, string> = {
  'طب القلب والأوعية الدموية': 'cardiology',
  'طب الأطفال': 'pediatrics',
  'طب العيون': 'ophthalmology',
  'طب الأسنان': 'dentistry',
  'الجراحة العامة': 'generalSurgery',
  'طب النساء والتوليد': 'obgyn',
  'طب الأعصاب': 'neurology',
  'الطب الباطني': 'internalMedicine',
  'طب العظام والمفاصل': 'orthopedics',
  'طب الجلدية': 'dermatology',
  'طب الأنف والأذن والحنجرة': 'ent',
  'طب المسالك البولية': 'urology',
  'طب الأورام': 'oncology',
  'طب الطوارئ': 'emergency',
  'الطب النفسي': 'psychiatry',
  'طب الغدد الصماء': 'endocrinology',
  'طب الكلى': 'nephrology',
  'طب الجهاز الهضمي': 'gastroenterology',
  'طب الرئة والصدر': 'pulmonology',
  'الطب العام': 'generalMedicine',
  'طب الأسرة': 'familyMedicine',
  'التخدير والإنعاش': 'anesthesiology',
  'طب الأشعة': 'radiology',
}

interface ProfileData {
  firstName?: string
  lastName?: string
  avatarUrl?: string
  bio?: string
  city?: string
  country?: string
  phone?: string
  gender?: string
  dateOfBirth?: string
  bloodType?: string
  allergies?: string[]
  chronicDiseases?: string[]
  healthStatus?: string
  specialization?: string
  yearsOfExperience?: number
  piCreditBalance?: number
  piBalance?: number
}

export default function ProfilePage() {
  const { data: session, status } = useSession()
  const { locale, dir } = useAppLocale()
  const t = useTranslations('profile')
  const tSpecs = useTranslations('onboarding.doctor.specializations')
  const router = useRouter()

  const [profile, setProfile] = useState<ProfileData>({})
  const [isLoading, setIsLoading] = useState(true)
  const [isEditing, setIsEditing] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const [avatarUploading, setAvatarUploading] = useState(false)
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null)
  const avatarInputRef = useRef<HTMLInputElement>(null)
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null)
  const [activeTab, setActiveTab] = useState<'info' | 'health' | 'settings'>(() => {
    if (typeof window !== 'undefined') {
      const p = new URLSearchParams(window.location.search).get('tab')
      if (p === 'health' || p === 'settings') return p
    }
    return 'info'
  })

  useEffect(() => {
    if (status === 'unauthenticated') router.push('/login')
  }, [status, router])

  const fetchProfile = useCallback(async () => {
    try {
      const res = await fetch('/api/profile')
      const data = await res.json()
      if (session?.user?.role === 'DOCTOR' && data.success && data.data === null) {
        router.replace('/onboarding/doctor')
        return
      }
      if (data.success && data.data) setProfile(data.data)
    } finally { setIsLoading(false) }
  }, [session?.user?.role, router])

  useEffect(() => {
    if (session) void fetchProfile()
  }, [session, fetchProfile])

  async function handleAvatarPick(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    e.target.value = ''

    const isImage =
      file.type.startsWith('image/') ||
      file.type === '' ||
      /\.(jpe?g|png|webp|heic|heif)$/i.test(file.name)
    if (!isImage) {
      setMessage({ type: 'error', text: t('messages.invalidImage') })
      return
    }
    if (file.size > 10 * 1024 * 1024) {
      setMessage({ type: 'error', text: t('messages.imageTooLarge') })
      return
    }

    setAvatarUploading(true)
    setMessage(null)

    const localPreview = URL.createObjectURL(file)
    setAvatarPreview(localPreview)

    try {
      let toUpload = file
      try {
        const { compressImageForUpload } = await import('@/lib/client/image-compress')
        toUpload = await compressImageForUpload(file)
      } catch { /* original */ }

      const fd = new FormData()
      fd.append('file', toUpload)

      const res = await fetch('/api/profile/avatar', { method: 'POST', body: fd })
      const data = await res.json()

      if (!data.success || !data.data?.avatarUrl) {
        setAvatarPreview(null)
        setMessage({
          type: 'error',
          text:
            data.message ??
            data.error?.message ??
            data.data?.message ??
            (res.ok
              ? t('messages.avatarUploadFailed')
              : t('messages.avatarUploadFailedStatus', { status: res.status })),
        })
        return
      }

      setProfile(p => ({ ...p, avatarUrl: data.data.avatarUrl }))
      setMessage({ type: 'success', text: t('messages.avatarUpdated') })
    } catch {
      setAvatarPreview(null)
      setMessage({ type: 'error', text: t('messages.avatarUploadError') })
    } finally {
      setAvatarUploading(false)
      URL.revokeObjectURL(localPreview)
      setAvatarPreview(null)
    }
  }

  async function handleSave() {
    setIsSaving(true)
    setMessage(null)
    try {
      const res = await fetch('/api/profile', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(profile),
      })
      const data = await res.json()
      if (data.success) {
        setMessage({ type: 'success', text: t('messages.saveSuccess') })
        setIsEditing(false)
      } else {
        setMessage({
          type: 'error',
          text: data.error?.message ?? data.message ?? data.data?.message ?? t('messages.saveError'),
        })
      }
    } catch { setMessage({ type: 'error', text: t('messages.connectionError') }) }
    finally { setIsSaving(false) }
  }

  if (!session || isLoading) return (
    <div className="min-h-screen bg-slate-950 flex items-center justify-center">
      <div className="animate-spin w-8 h-8 border-2 border-emerald-500 border-t-transparent rounded-full" />
    </div>
  )

  const role = session.user.role
  const isClient = role === 'CLIENT'
  const isDoctor = role === 'DOCTOR'
  const listSep = locale === 'ar' ? '، ' : ', '
  const arrow = dir === 'rtl' ? '←' : '→'

  const roleLabel: Record<string, string> = {
    CLIENT: t('roles.CLIENT'),
    DOCTOR: t('roles.DOCTOR'),
    FACILITY: t('roles.FACILITY'),
    ADMIN: t('roles.ADMIN'),
    OWNER: t('roles.OWNER'),
  }

  const healthStatuses = HEALTH_STATUS_META.map(h => ({
    ...h,
    label: t(`healthStatuses.${h.key}`),
  }))

  const currentHealthStatus = healthStatuses.find(h => h.key === (profile.healthStatus ?? 'UNSPECIFIED'))
    ?? healthStatuses[7]

  const localizeSpec = (spec: string) => {
    const key = SPEC_KEY_MAP[spec]
    return key ? tSpecs(key) : spec
  }

  const displayName = profile.firstName
    ? `${profile.firstName} ${profile.lastName ?? ''}`
    : session.user.email ?? `@${session.user.piUsername}`

  const avatarLetter = (profile.firstName?.[0] ?? session.user.email?.[0] ?? 'U').toUpperCase()
  const displayAvatar = avatarPreview ?? profile.avatarUrl
  const canUploadAvatar = isClient || isDoctor

  return (
    <div className="min-h-screen bg-slate-950" dir={dir}>
      <Navbar locale={locale} />
      <div className={`mx-auto px-4 sm:px-6 py-12 ${isDoctor ? 'max-w-6xl' : 'max-w-2xl'}`}>

        {/* Header Card */}
        <div className="bg-white/[0.03] border border-white/[0.08] rounded-2xl p-6 mb-6">
          <div className="flex items-center gap-5">

            {/* Avatar */}
            <div className="relative">
              <button
                type="button"
                disabled={!isEditing || !canUploadAvatar || avatarUploading}
                onClick={() => isEditing && canUploadAvatar && avatarInputRef.current?.click()}
                className={`w-20 h-20 rounded-2xl bg-gradient-to-br from-primary/20 to-accent/20 border border-primary/25 flex items-center justify-center text-3xl font-bold text-accent overflow-hidden relative ${
                  isEditing && canUploadAvatar ? 'cursor-pointer hover:ring-2 hover:ring-accent/40 transition-all' : 'cursor-default'
                }`}
              >
                {displayAvatar
                  ? <Image src={displayAvatar} alt="avatar" width={80} height={80} unoptimized className="w-full h-full object-cover" />
                  : avatarLetter
                }
                {avatarUploading && (
                  <div className="absolute inset-0 bg-black/50 flex items-center justify-center">
                    <div className="animate-spin w-6 h-6 border-2 border-accent border-t-transparent rounded-full" />
                  </div>
                )}
              </button>
              {isEditing && canUploadAvatar && (
                <>
                  <input
                    ref={avatarInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={handleAvatarPick}
                  />
                  <button
                    type="button"
                    disabled={avatarUploading}
                    onClick={() => avatarInputRef.current?.click()}
                    className="absolute -bottom-1 -end-1 w-7 h-7 rounded-full bg-primary border-2 border-slate-950 flex items-center justify-center text-xs hover:bg-primary-400 transition-colors disabled:opacity-50"
                    title={t('header.changeAvatarTitle')}
                  >
                    📷
                  </button>
                </>
              )}
              {isClient && (
                <div className={`absolute -bottom-1 -start-1 w-6 h-6 rounded-full border-2 border-slate-950 flex items-center justify-center text-xs ${currentHealthStatus.bg} border`}>
                  {currentHealthStatus.icon}
                </div>
              )}
            </div>

            {/* Info */}
            <div className="flex-1">
              <h1 className="text-xl font-bold text-white">{displayName}</h1>
              <div className="flex items-center gap-2 mt-1 flex-wrap">
                <span className="px-2.5 py-0.5 text-xs bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 rounded-full">
                  {roleLabel[role] ?? role}
                </span>
                {isClient && (
                  <span className={`px-2.5 py-0.5 text-xs border rounded-full ${currentHealthStatus.bg} ${currentHealthStatus.color}`}>
                    {currentHealthStatus.icon} {currentHealthStatus.label}
                  </span>
                )}
                {isDoctor && profile.specialization && (
                  <span className="px-2.5 py-0.5 text-xs bg-blue-500/10 text-blue-400 border border-blue-500/20 rounded-full">
                    {localizeSpec(profile.specialization)}
                  </span>
                )}
              </div>
              {session.user.piUsername && (
                <p className="text-purple-400 text-xs mt-1" dir="ltr">🟣 @{session.user.piUsername}</p>
              )}
              {isClient && (
                <p className="text-emerald-400 text-xs mt-1">
                  💰 {t('header.platformBalance', { amount: Number(profile.piCreditBalance ?? 0).toFixed(4) })}
                  <span className="text-slate-500 block">{t('header.platformBalanceNote')}</span>
                </p>
              )}
              {isDoctor && (
                <p className="text-purple-400 text-xs mt-1">
                  💰 {t('header.doctorBalance', { amount: Number(profile.piBalance ?? 0).toFixed(4) })}
                  <Link href="/dashboard/doctor/withdrawals" className="text-emerald-400 block underline mt-0.5">
                    {t('header.withdrawLink')} {arrow}
                  </Link>
                </p>
              )}
            </div>

            {/* Edit Button */}
            <button onClick={() => setIsEditing(!isEditing)}
              className={`px-4 py-2 rounded-xl text-sm font-medium transition-all ${
                isEditing
                  ? 'bg-red-500/10 border border-red-500/20 text-red-400'
                  : 'bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 hover:bg-emerald-500/20'
              }`}>
              {isEditing ? t('header.cancel') : t('header.edit')}
            </button>
          </div>
        </div>

        {/* Message */}
        {message && (
          <div className={`mb-4 px-4 py-3 rounded-xl text-sm font-medium ${
            message.type === 'success'
              ? 'bg-emerald-500/10 border border-emerald-500/20 text-emerald-400'
              : 'bg-red-500/10 border border-red-500/20 text-red-400'
          }`}>
            {message.text}
          </div>
        )}

        <div className={`${isDoctor ? 'flex flex-col lg:flex-row gap-6 items-start' : ''}`}>

        {isDoctor && (
          <DoctorDocumentsSidebar approvalStatus={session.user.approvalStatus ?? undefined} />
        )}

        <div className={isDoctor ? 'flex-1 min-w-0 w-full' : 'w-full'}>

        {/* Tabs */}
        <div className="flex gap-2 mb-6">
          {[
            { key: 'info' as const, label: t('tabs.info'), icon: '👤' },
            ...(isClient ? [{ key: 'health' as const, label: t('tabs.health'), icon: '🏥' }] : []),
            { key: 'settings' as const, label: t('tabs.settings'), icon: '⚙️' },
          ].map(tab => (
            <button key={tab.key} onClick={() => setActiveTab(tab.key)}
              className={`px-4 py-2 rounded-xl text-sm font-medium transition-all ${
                activeTab === tab.key
                  ? 'bg-emerald-500 text-white'
                  : 'bg-white/5 text-slate-400 hover:text-white border border-white/10'
              }`}>
              {tab.icon} {tab.label}
            </button>
          ))}
        </div>

        {/* Tab: Info */}
        {activeTab === 'info' && (
          <div className="space-y-4">
            <div className="bg-white/[0.03] border border-white/[0.08] rounded-2xl p-5">
              <h3 className="text-white font-semibold mb-4">{t('info.title')}</h3>
              <div className="space-y-3">

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-slate-400 text-xs mb-1 block">{t('info.firstName')}</label>
                    {isEditing
                      ? <input value={profile.firstName ?? ''} onChange={e => setProfile(p => ({ ...p, firstName: e.target.value }))}
                          className="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-white text-sm focus:outline-none focus:border-emerald-500/50" />
                      : <p className="text-white text-sm">{profile.firstName ?? '-'}</p>
                    }
                  </div>
                  <div>
                    <label className="text-slate-400 text-xs mb-1 block">{t('info.lastName')}</label>
                    {isEditing
                      ? <input value={profile.lastName ?? ''} onChange={e => setProfile(p => ({ ...p, lastName: e.target.value }))}
                          className="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-white text-sm focus:outline-none focus:border-emerald-500/50" />
                      : <p className="text-white text-sm">{profile.lastName ?? '-'}</p>
                    }
                  </div>
                </div>

                <div>
                  <label className="text-slate-400 text-xs mb-1 block">{t('info.phone')}</label>
                  {isEditing
                    ? <input dir="ltr" value={profile.phone ?? ''} onChange={e => setProfile(p => ({ ...p, phone: e.target.value }))}
                        placeholder="+966xxxxxxxxx"
                        className="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-white text-sm focus:outline-none focus:border-emerald-500/50 text-start" />
                    : <p className="text-white text-sm" dir="ltr">{profile.phone ?? '-'}</p>
                  }
                </div>

                <div>
                  {!isEditing && (
                    <label className="text-slate-400 text-xs mb-1 block">{t('info.location')}</label>
                  )}
                {isEditing ? (
                  <CountryCitySelect
                    country={profile.country ?? 'SA'}
                    city={profile.city ?? ''}
                    onCountryChange={country => setProfile(p => ({ ...p, country, city: '' }))}
                    onCityChange={city => setProfile(p => ({ ...p, city }))}
                    inputClassName="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-white text-sm focus:outline-none focus:border-emerald-500/50"
                    labelClassName="text-slate-400 text-xs mb-1 block"
                  />
                ) : (
                  <p className="text-white text-sm">
                    {[profile.city, profile.country].filter(Boolean).join(listSep) || '-'}
                  </p>
                )}
                </div>

                {isEditing && (
                  <div>
                    <label className="text-slate-400 text-xs mb-1 block">{t('info.gender')}</label>
                    <select value={profile.gender ?? ''} onChange={e => setProfile(p => ({ ...p, gender: e.target.value }))}
                      className="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-white text-sm focus:outline-none focus:border-emerald-500/50">
                      <option value="">{t('info.selectPlaceholder')}</option>
                      <option value="MALE">{t('info.male')}</option>
                      <option value="FEMALE">{t('info.female')}</option>
                    </select>
                  </div>
                )}

                {isDoctor && (
                  <>
                    <div>
                      <label className="text-slate-400 text-xs mb-1 block">{t('info.bio')}</label>
                      {isEditing
                        ? <textarea value={profile.bio ?? ''} onChange={e => setProfile(p => ({ ...p, bio: e.target.value }))}
                            rows={3} className="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-white text-sm focus:outline-none focus:border-emerald-500/50 resize-none" />
                        : <p className="text-white text-sm">{profile.bio ?? '-'}</p>
                      }
                    </div>
                    <div>
                      <label className="text-slate-400 text-xs mb-1 block">{t('info.yearsOfExperience')}</label>
                      {isEditing
                        ? <input type="number" value={profile.yearsOfExperience ?? 0} onChange={e => setProfile(p => ({ ...p, yearsOfExperience: parseInt(e.target.value) }))}
                            className="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-white text-sm focus:outline-none focus:border-emerald-500/50" />
                        : <p className="text-white text-sm">{t('info.yearsValue', { count: profile.yearsOfExperience ?? 0 })}</p>
                      }
                    </div>
                  </>
                )}

              </div>
            </div>

            {isEditing && canUploadAvatar && (
              <div className="mpi-card rounded-2xl p-5">
                <h3 className="text-white font-semibold mb-2">{t('info.avatarSectionTitle')}</h3>
                <p className="text-slate-400 text-sm mb-3">
                  {t('info.avatarSectionDesc')}
                </p>
                <button
                  type="button"
                  disabled={avatarUploading}
                  onClick={() => avatarInputRef.current?.click()}
                  className="w-full py-3 rounded-xl border border-dashed border-white/20 text-slate-300 hover:border-accent/40 hover:text-accent transition-all text-sm disabled:opacity-50"
                >
                  {avatarUploading ? t('info.avatarUploading') : t('info.pickFromGallery')}
                </button>
                <p className="text-slate-500 text-xs mt-2">{t('info.avatarLimits')}</p>
              </div>
            )}
          </div>
        )}

        {/* Tab: Health (clients only) */}
        {activeTab === 'health' && isClient && (
          <div className="space-y-4">

            <div className="bg-white/[0.03] border border-white/[0.08] rounded-2xl p-5">
              <h3 className="text-white font-semibold mb-4">{t('health.statusTitle')}</h3>
              <div className="grid grid-cols-2 gap-2">
                {healthStatuses.map(hs => (
                  <button key={hs.key}
                    onClick={() => isEditing && setProfile(p => ({ ...p, healthStatus: hs.key }))}
                    disabled={!isEditing}
                    className={`flex items-center gap-2 px-3 py-2.5 rounded-xl border text-sm transition-all ${
                      profile.healthStatus === hs.key || (!profile.healthStatus && hs.key === 'UNSPECIFIED')
                        ? `${hs.bg} ${hs.color} font-medium`
                        : 'bg-white/[0.02] border-white/[0.06] text-slate-400'
                    } ${isEditing ? 'hover:border-white/20 cursor-pointer' : 'cursor-default'}`}>
                    <span>{hs.icon}</span>
                    <span className="text-xs">{hs.label}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="bg-white/[0.03] border border-white/[0.08] rounded-2xl p-5">
              <h3 className="text-white font-semibold mb-4">{t('health.medicalInfoTitle')}</h3>
              <div className="space-y-3">

                <div>
                  <label className="text-slate-400 text-xs mb-1 block">{t('health.bloodType')}</label>
                  {isEditing
                    ? <select value={profile.bloodType ?? ''} onChange={e => setProfile(p => ({ ...p, bloodType: e.target.value }))}
                        className="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-white text-sm focus:outline-none focus:border-emerald-500/50">
                        <option value="">{t('health.selectPlaceholder')}</option>
                        {['A+', 'A-', 'B+', 'B-', 'O+', 'O-', 'AB+', 'AB-'].map(bt => (
                          <option key={bt} value={bt}>{bt}</option>
                        ))}
                      </select>
                    : <p className="text-white text-sm">{profile.bloodType ?? '-'}</p>
                  }
                </div>

                <div>
                  <label className="text-slate-400 text-xs mb-1 block">{t('health.allergies')}</label>
                  {isEditing
                    ? <input value={profile.allergies?.join(', ') ?? ''} onChange={e => setProfile(p => ({ ...p, allergies: e.target.value.split(',').map(s => s.trim()).filter(Boolean) }))}
                        placeholder={t('health.allergiesPlaceholder')}
                        className="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-white text-sm focus:outline-none focus:border-emerald-500/50" />
                    : <p className="text-white text-sm">{profile.allergies?.join(listSep) ?? '-'}</p>
                  }
                </div>

                <div>
                  <label className="text-slate-400 text-xs mb-1 block">{t('health.chronicDiseases')}</label>
                  {isEditing
                    ? <input value={profile.chronicDiseases?.join(', ') ?? ''} onChange={e => setProfile(p => ({ ...p, chronicDiseases: e.target.value.split(',').map(s => s.trim()).filter(Boolean) }))}
                        placeholder={t('health.chronicPlaceholder')}
                        className="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-white text-sm focus:outline-none focus:border-emerald-500/50" />
                    : <p className="text-white text-sm">{profile.chronicDiseases?.join(listSep) ?? '-'}</p>
                  }
                </div>

              </div>
            </div>
          </div>
        )}

        {/* Tab: Settings */}
        {activeTab === 'settings' && (
          <div className="space-y-4">
            <div className="bg-white/[0.03] border border-white/[0.08] rounded-2xl p-5">
              <h3 className="text-white font-semibold mb-4">{t('settings.accountInfoTitle')}</h3>
              <div className="space-y-3 text-sm">
                {session.user.email && (
                  <div className="flex justify-between py-2 border-b border-white/5">
                    <span className="text-slate-400">{t('settings.email')}</span>
                    <span className="text-white" dir="ltr">{session.user.email}</span>
                  </div>
                )}
                {session.user.piUsername && (
                  <div className="flex justify-between py-2 border-b border-white/5">
                    <span className="text-slate-400">{t('settings.piAccount')}</span>
                    <span className="text-purple-400" dir="ltr">@{session.user.piUsername}</span>
                  </div>
                )}
                <div className="flex justify-between py-2 border-b border-white/5">
                  <span className="text-slate-400">{t('settings.role')}</span>
                  <span className="text-emerald-400">{roleLabel[role] ?? role}</span>
                </div>
                <div className="flex justify-between items-start gap-3 py-2">
                  <span className="text-slate-400 shrink-0">{t('settings.accountId')}</span>
                  <CopyableText value={session.user.id} />
                </div>
              </div>
            </div>

           <SettingsTab
             userEmail={session.user.email}
             piUsername={session.user.piUsername}
             piUid={session.user.piUid}
           />

            <div className="bg-white/[0.03] border border-white/[0.08] rounded-2xl p-5">
              <h3 className="text-white font-semibold mb-4">{t('settings.quickLinksTitle')}</h3>
              <div className="space-y-2">
                {[
                  { label: t('settings.dashboard'), href: role === 'DOCTOR' ? '/dashboard/doctor/schedule' : role === 'ADMIN' || role === 'OWNER' ? '/admin' : '/dashboard/client/appointments', icon: '🏠' },
                  { label: t('settings.myAppointments'), href: '/dashboard/client/appointments', icon: '📅' },
                  { label: t('settings.doctors'), href: '/doctors', icon: '👨‍⚕️' },
                  ...(role === 'DOCTOR' ? [
                    { label: t('settings.paymentSettings'), href: '/dashboard/doctor/payment-settings', icon: '💳' },
                    { label: t('settings.premio'), href: '/dashboard/doctor/premio', icon: '💎' },
                  ] : []),
                  ...(role === 'OWNER' ? [{ label: t('settings.ownerPanel'), href: '/owner', icon: '👑' }] : []),
                ].map(link => (
                  <Link key={link.href} href={link.href}
                    className="flex items-center gap-3 p-3 bg-white/[0.02] hover:bg-white/[0.05] border border-white/5 hover:border-white/10 rounded-xl transition-all">
                    <span>{link.icon}</span>
                    <span className="text-sm text-slate-300">{link.label}</span>
                    <span className="ms-auto text-slate-600 text-xs">{arrow}</span>
                  </Link>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Save Button */}
        {isEditing && (
          <button onClick={handleSave} disabled={isSaving}
            className="w-full mt-6 bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-400 disabled:opacity-50 text-white font-semibold py-3 rounded-xl transition-all">
            {isSaving ? t('save.saving') : t('save.submit')}
          </button>
        )}

        </div>
        </div>

      </div>
    </div>
  )
}
