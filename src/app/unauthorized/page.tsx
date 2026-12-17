import Link from 'next/link'
import { getLocale, getTranslations } from 'next-intl/server'
import { isRtlLocale } from '@/i18n/locales'

export default async function UnauthorizedPage() {
  const locale = await getLocale()
  const t = await getTranslations('unauthorizedPage')
  const dir = isRtlLocale(locale) ? 'rtl' : 'ltr'

  return (
    <div
      className="min-h-screen bg-slate-950 flex items-center justify-center px-4"
      dir={dir}
    >
      <div className="text-center">
        <div className="text-6xl mb-4">🚫</div>
        <h1 className="text-white text-2xl font-bold mb-2">{t('title')}</h1>
        <p className="text-slate-400 mb-6">{t('description')}</p>
        <Link
          href="/"
          className="inline-block px-6 py-3 bg-emerald-500 hover:bg-emerald-400 text-white rounded-xl font-medium transition-colors"
        >
          {t('backHome')}
        </Link>
      </div>
    </div>
  )
}
