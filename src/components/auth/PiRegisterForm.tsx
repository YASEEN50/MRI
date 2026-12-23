'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { AuthLayout, AuthFooterLink } from '@/components/auth/AuthLayout'
import { signInWithPiNetwork } from '@/lib/pi/pi-auth-client'

type Role = 'CLIENT' | 'DOCTOR' | 'FACILITY'

const ROLE_OPTIONS: { value: Role; icon: string }[] = [
  { value: 'CLIENT', icon: '👤' },
  { value: 'DOCTOR', icon: '👨‍⚕️' },
  { value: 'FACILITY', icon: '🏥' },
]

export default function PiRegisterForm() {
  const router = useRouter()
  const t = useTranslations('auth')
  const [selectedRole, setSelectedRole] = useState<Role>('CLIENT')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  async function handlePiRegister() {
    setLoading(true)
    setError('')

    const result = await signInWithPiNetwork('/', { roleOnCreate: selectedRole })
    setLoading(false)

    if (!result.ok) {
      setError(result.error ?? t('registerFailed'))
      return
    }

    if (!result.redirectPath) {
      router.refresh()
    }
  }

  return (
    <AuthLayout
      subtitle={t('registerSubtitle')}
      cardTitle={t('registerCardTitle')}
      hint={t('registerHint')}
      error={error}
      footer={
        <AuthFooterLink href="/login?site=full">
          {t('hasAccount')} <strong style={{ color: 'var(--pi-accent)' }}>{t('signInWithPi')}</strong>
        </AuthFooterLink>
      }
    >
      <div className="space-y-3 mb-6">
        {ROLE_OPTIONS.map((role) => (
          <button
            key={role.value}
            type="button"
            onClick={() => setSelectedRole(role.value)}
            className={`w-full flex items-center gap-3 p-4 rounded-xl border text-start transition-all ${
              selectedRole === role.value
                ? 'border-primary/50 bg-primary/10'
                : 'border-white/10 bg-white/[0.03] hover:border-white/20'
            }`}
          >
            <span className="text-2xl" aria-hidden>{role.icon}</span>
            <div className="flex-1 min-w-0">
              <p className="text-white font-medium text-sm">{t(`roles.${role.value}.label`)}</p>
              <p className="text-slate-500 text-xs">{t(`roles.${role.value}.description`)}</p>
            </div>
            {selectedRole === role.value && (
              <span className="text-accent text-sm shrink-0">✓</span>
            )}
          </button>
        ))}
      </div>

      <button
        type="button"
        onClick={() => void handlePiRegister()}
        disabled={loading}
        className="pi-auth-btn pi-auth-btn-pi w-full"
      >
        {loading ? (
          <>
            <span className="pi-auth-spinner" /> {t('registerCreating')}
          </>
        ) : (
          <>{t('registerSubmitBtn')}</>
        )}
      </button>

      <p className="text-slate-500 text-xs text-center mt-4 leading-relaxed">
        {t('registerExistingPiNotice')}
      </p>
    </AuthLayout>
  )
}
