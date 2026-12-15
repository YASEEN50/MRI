import { getRequestConfig } from 'next-intl/server'
import { cookies } from 'next/headers'
import { mergeLocaleMessages, normalizeLocale } from './locales'

export default getRequestConfig(async () => {
  const cookieStore = await cookies()
  const locale = normalizeLocale(cookieStore.get('locale')?.value)
  const enMessages = (await import('../messages/en.json')).default as Record<string, unknown>

  if (locale === 'en') {
    return { locale, messages: enMessages }
  }

  const localeMessages = (await import(`../messages/${locale}.json`)).default as Record<string, unknown>
  return {
    locale,
    messages: locale === 'ar' ? localeMessages : mergeLocaleMessages(enMessages, localeMessages),
  }
})
