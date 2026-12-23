'use client'

import { useEffect, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import PiLoginButton from '@/components/auth/PiLoginButton'
import { AuthLayout, AuthFooterLink } from '@/components/auth/AuthLayout'
import { isPiBrowser } from '@/lib/pi/pi-auth-client'

export default function LoginPage() {
  const searchParams = useSearchParams()
  const t = useTranslations('auth')
  const [callbackUrl, setCallbackUrl] = useState('/')

  useEffect(() => {
    const paramCallback = searchParams.get('callbackUrl')
    if (paramCallback) {
      setCallbackUrl(paramCallback)
      return
    }
    if (isPiBrowser()) setCallbackUrl('/')
  }, [searchParams])

  return (
    <AuthLayout
      subtitle={t('loginSubtitle')}
      cardTitle={t('loginCardTitle')}
      hint={t('loginHint')}
      footer={
        <AuthFooterLink href="/register?site=full">
          {t('noAccount')} <strong style={{ color: 'var(--pi-accent)' }}>{t('createAccountPi')}</strong>
        </AuthFooterLink>
      }
    >
      <div className="space-y-4">
        <div className="rounded-xl border border-primary/20 bg-primary/5 p-4 text-center">
          <p className="text-slate-300 text-sm leading-relaxed">
            {t('piExclusivePrefix')} <strong className="text-accent">{t('piExclusiveBrand')}</strong>
          </p>
        </div>

        <PiLoginButton callbackUrl={callbackUrl} />

        <p className="text-slate-500 text-xs text-center leading-relaxed">
          {t('loginDisclaimer')}
        </p>
      </div>
    </AuthLayout>
  )
}
