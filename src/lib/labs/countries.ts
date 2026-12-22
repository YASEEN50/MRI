export const COMMON_COUNTRY_CODES = [
  'SA', 'EG', 'TR', 'JO', 'AE', 'KW', 'QA', 'BH', 'OM', 'YE',
  'IQ', 'LB', 'SY', 'PS', 'SD', 'LY', 'TN', 'DZ', 'MA',
  'DE', 'FR', 'GB', 'ES', 'IT', 'NL', 'CH', 'AT', 'SE', 'RU',
  'IN', 'PK', 'MY', 'SG', 'CN', 'JP', 'KR', 'TH', 'ID',
  'US', 'CA', 'BR', 'AU', 'NG', 'KE', 'ZA',
] as const

const FALLBACK_NAMES: Record<string, { ar: string; en: string }> = {
  SA: { ar: 'السعودية', en: 'Saudi Arabia' },
  EG: { ar: 'مصر', en: 'Egypt' },
  TR: { ar: 'تركيا', en: 'Turkey' },
  JO: { ar: 'الأردن', en: 'Jordan' },
  AE: { ar: 'الإمارات', en: 'UAE' },
  KW: { ar: 'الكويت', en: 'Kuwait' },
  QA: { ar: 'قطر', en: 'Qatar' },
  BH: { ar: 'البحرين', en: 'Bahrain' },
  OM: { ar: 'عُمان', en: 'Oman' },
  YE: { ar: 'اليمن', en: 'Yemen' },
  IQ: { ar: 'العراق', en: 'Iraq' },
  LB: { ar: 'لبنان', en: 'Lebanon' },
  SY: { ar: 'سوريا', en: 'Syria' },
  PS: { ar: 'فلسطين', en: 'Palestine' },
  SD: { ar: 'السودان', en: 'Sudan' },
  LY: { ar: 'ليبيا', en: 'Libya' },
  TN: { ar: 'تونس', en: 'Tunisia' },
  DZ: { ar: 'الجزائر', en: 'Algeria' },
  MA: { ar: 'المغرب', en: 'Morocco' },
  DE: { ar: 'ألمانيا', en: 'Germany' },
  FR: { ar: 'فرنسا', en: 'France' },
  GB: { ar: 'المملكة المتحدة', en: 'United Kingdom' },
  ES: { ar: 'إسبانيا', en: 'Spain' },
  IT: { ar: 'إيطاليا', en: 'Italy' },
  NL: { ar: 'هولندا', en: 'Netherlands' },
  CH: { ar: 'سويسرا', en: 'Switzerland' },
  AT: { ar: 'النمسا', en: 'Austria' },
  SE: { ar: 'السويد', en: 'Sweden' },
  RU: { ar: 'روسيا', en: 'Russia' },
  IN: { ar: 'الهند', en: 'India' },
  PK: { ar: 'باكستان', en: 'Pakistan' },
  MY: { ar: 'ماليزيا', en: 'Malaysia' },
  SG: { ar: 'سنغافورة', en: 'Singapore' },
  CN: { ar: 'الصين', en: 'China' },
  JP: { ar: 'اليابان', en: 'Japan' },
  KR: { ar: 'كوريا الجنوبية', en: 'South Korea' },
  TH: { ar: 'تايلاند', en: 'Thailand' },
  ID: { ar: 'إندونيسيا', en: 'Indonesia' },
  US: { ar: 'الولايات المتحدة', en: 'United States' },
  CA: { ar: 'كندا', en: 'Canada' },
  BR: { ar: 'البرازيل', en: 'Brazil' },
  AU: { ar: 'أستراليا', en: 'Australia' },
  NG: { ar: 'نيجيريا', en: 'Nigeria' },
  KE: { ar: 'كينيا', en: 'Kenya' },
  ZA: { ar: 'جنوب أفريقيا', en: 'South Africa' },
}

export function getCountryDisplayName(code: string, locale: string): string {
  const upper = code.trim().toUpperCase()
  if (!upper) return ''
  try {
    const display = new Intl.DisplayNames([locale], { type: 'region' }).of(upper)
    if (display && display !== upper) return display
  } catch {
    // Fallback below
  }
  const fb = FALLBACK_NAMES[upper]
  if (!fb) return upper
  return locale.startsWith('ar') ? fb.ar : fb.en
}

export interface CountryOption {
  code: string
  label: string
  count?: number
}

export function buildLabCountryOptions(
  locale: string,
  directoryCounts: Array<{ code: string; count: number }> = [],
): CountryOption[] {
  const countMap = new Map<string, number>()
  for (const row of directoryCounts) {
    const c = row.code?.trim().toUpperCase()
    if (!c) continue
    countMap.set(c, (countMap.get(c) ?? 0) + row.count)
  }

  const allCodes = Array.from(new Set([...countMap.keys(), ...COMMON_COUNTRY_CODES]))
  const options: CountryOption[] = allCodes.map((code) => ({
    code,
    label: getCountryDisplayName(code, locale),
    count: countMap.get(code),
  }))

  return options.sort((a, b) => {
    const aHas = (a.count ?? 0) > 0 ? 1 : 0
    const bHas = (b.count ?? 0) > 0 ? 1 : 0
    if (aHas !== bHas) return bHas - aHas
    return a.label.localeCompare(b.label, locale)
  })
}
