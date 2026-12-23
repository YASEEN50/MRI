'use client'
// src/app/verify-email/page.tsx
import { Suspense } from 'react'
import { useSearchParams } from 'next/navigation'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { useAppLocale } from '@/hooks/useAppLocale'

function VerifyEmailContent() {
  const params = useSearchParams()
  const { dir } = useAppLocale()
  const t = useTranslations('verifyEmail')
  const success = params.get('success') === 'true'
  const error = params.get('error')

  if (success) {
    return (
      <div className="min-h-screen bg-[#0a0f1e] flex items-center justify-center px-4" dir={dir}>
        <div className="text-center max-w-md">
          <div className="text-6xl mb-4">✅</div>
          <h1 className="text-2xl font-bold text-white mb-2">{t('successTitle')}</h1>
          <p className="text-slate-400 mb-6 text-sm">{t('successSubtitle')}</p>
          <Link
            href="/login?site=full"
            className="inline-block px-6 py-3 bg-gradient-to-r from-emerald-500 to-teal-600 text-white rounded-xl font-semibold text-sm transition-all hover:from-emerald-400 hover:to-teal-500"
          >
            {t('loginBtn')}
          </Link>
        </div>
      </div>
    )
  }

  const errorMessages: Record<string, string> = {
    invalid: t('invalidError'),
    expired: t('expiredError'),
    server: t('serverError'),
  }

  return (
    <div className="min-h-screen bg-[#0a0f1e] flex items-center justify-center px-4" dir={dir}>
      <div className="text-center max-w-md">
        {error ? (
          <>
            <div className="text-6xl mb-4">❌</div>
            <h1 className="text-2xl font-bold text-white mb-2">{t('failedTitle')}</h1>
            <p className="text-slate-400 mb-6 text-sm">{errorMessages[error] ?? t('defaultError')}</p>
            <div className="flex gap-3 justify-center">
              <Link
                href="/login?site=full"
                className="px-5 py-2.5 bg-white/5 hover:bg-white/10 border border-white/10 text-slate-300 rounded-xl text-sm transition-all"
              >
                {t('loginBtn')}
              </Link>
            </div>
          </>
        ) : (
          <>
            <div className="text-6xl mb-4">📧</div>
            <h1 className="text-2xl font-bold text-white mb-2">{t('checkTitle')}</h1>
            <p className="text-slate-400 mb-2 text-sm">{t('checkSubtitle')}</p>
            <p className="text-slate-500 text-xs">{t('checkSpam')}</p>
          </>
        )}
      </div>
    </div>
  )
}

export default function VerifyEmailPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#0a0f1e] flex items-center justify-center">
          <div className="animate-spin w-8 h-8 border-2 border-emerald-500 border-t-transparent rounded-full" />
        </div>
      }
    >
      <VerifyEmailContent />
    </Suspense>
  )
}
