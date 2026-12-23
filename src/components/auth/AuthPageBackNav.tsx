'use client'

import { usePathname, useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useAppLocale } from '@/hooks/useAppLocale'
import { markScrollRestoreOnNextNav } from '@/lib/navigation/scroll-restoration'

const BACK_TARGETS: Record<string, string> = {
  '/register': '/login',
  '/forgot-password': '/login',
  '/reset-password': '/login',
}

export default function AuthPageBackNav() {
  const pathname = usePathname()
  const router = useRouter()
  const { dir } = useAppLocale()
  const t = useTranslations('auth')
  const backHref = BACK_TARGETS[pathname]
  if (!backHref) return null

  function handleBack() {
    markScrollRestoreOnNextNav(backHref, '')
    router.push(backHref)
  }

  return (
    <div className="max-w-md mx-auto px-4 pt-4" dir={dir}>
      <button
        type="button"
        onClick={handleBack}
        className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium text-slate-300 bg-white/5 border border-white/10 hover:bg-white/10 hover:text-white transition-all"
      >
        <span aria-hidden>←</span>
        {t('back')}
      </button>
    </div>
  )
}
