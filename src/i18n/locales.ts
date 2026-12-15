export const SUPPORTED_LOCALES = ['ar', 'en', 'fr', 'es', 'de', 'tr', 'ru', 'zh'] as const
export type AppLocale = (typeof SUPPORTED_LOCALES)[number]

export interface LocaleOption {
  code: AppLocale
  label: string
  nativeLabel: string
  flag: string
  dir: 'rtl' | 'ltr'
  dateLocale: string
}

export const LOCALE_OPTIONS: readonly LocaleOption[] = [
  { code: 'ar', label: 'العربية', nativeLabel: 'العربية', flag: '🇸🇦', dir: 'rtl', dateLocale: 'ar-SA' },
  { code: 'en', label: 'English', nativeLabel: 'English', flag: '🇺🇸', dir: 'ltr', dateLocale: 'en-US' },
  { code: 'fr', label: 'Français', nativeLabel: 'Français', flag: '🇫🇷', dir: 'ltr', dateLocale: 'fr-FR' },
  { code: 'es', label: 'Español', nativeLabel: 'Español', flag: '🇪🇸', dir: 'ltr', dateLocale: 'es-ES' },
  { code: 'de', label: 'Deutsch', nativeLabel: 'Deutsch', flag: '🇩🇪', dir: 'ltr', dateLocale: 'de-DE' },
  { code: 'tr', label: 'Türkçe', nativeLabel: 'Türkçe', flag: '🇹🇷', dir: 'ltr', dateLocale: 'tr-TR' },
  { code: 'ru', label: 'Русский', nativeLabel: 'Русский', flag: '🇷🇺', dir: 'ltr', dateLocale: 'ru-RU' },
  { code: 'zh', label: '中文', nativeLabel: '中文', flag: '🇨🇳', dir: 'ltr', dateLocale: 'zh-CN' },
] as const

export const LOCALE_STORAGE_KEY = 'mri_locale'

export function normalizeLocale(raw?: string | null): AppLocale {
  const lower = (raw ?? '').trim().toLowerCase().split('-')[0]
  return (SUPPORTED_LOCALES as readonly string[]).includes(lower)
    ? (lower as AppLocale)
    : 'ar'
}

export function getLocaleMeta(locale?: string | null): LocaleOption {
  const code = normalizeLocale(locale)
  return LOCALE_OPTIONS.find(o => o.code === code) ?? LOCALE_OPTIONS[0]
}

export function isRtlLocale(locale?: string | null): boolean {
  return normalizeLocale(locale) === 'ar'
}

export function mergeLocaleMessages(
  base: Record<string, unknown>,
  override: Record<string, unknown>,
): Record<string, unknown> {
  const out: Record<string, unknown> = { ...base }
  for (const [key, val] of Object.entries(override)) {
    if (
      val &&
      typeof val === 'object' &&
      !Array.isArray(val) &&
      base[key] &&
      typeof base[key] === 'object' &&
      !Array.isArray(base[key])
    ) {
      out[key] = mergeLocaleMessages(
        base[key] as Record<string, unknown>,
        val as Record<string, unknown>,
      )
    } else {
      out[key] = val
    }
  }
  return out
}
