'use client'

import { useLocale } from 'next-intl'
import { type AppLocale, getLocaleMeta } from '@/i18n/locales'

export type { AppLocale }

export function useAppLocale() {
  const raw = useLocale()
  const meta = getLocaleMeta(raw)
  return {
    locale: meta.code as AppLocale,
    isRTL: meta.dir === 'rtl',
    dir: meta.dir,
    dateLocale: meta.dateLocale,
  }
}
