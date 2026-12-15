import { City, Country, State } from 'country-state-city'
import countriesI18n from 'i18n-iso-countries'
import arLocale from 'i18n-iso-countries/langs/ar.json'
import enLocale from 'i18n-iso-countries/langs/en.json'
import frLocale from 'i18n-iso-countries/langs/fr.json'
import esLocale from 'i18n-iso-countries/langs/es.json'
import deLocale from 'i18n-iso-countries/langs/de.json'
import trLocale from 'i18n-iso-countries/langs/tr.json'
import ruLocale from 'i18n-iso-countries/langs/ru.json'
import zhLocale from 'i18n-iso-countries/langs/zh.json'
import { normalizeLocale } from '@/i18n/locales'

for (const pack of [arLocale, enLocale, frLocale, esLocale, deLocale, trLocale, ruLocale, zhLocale]) {
  countriesI18n.registerLocale(pack)
}

export interface GeoCountry {
  code: string
  name: string
  nameAr: string
  nameLocalized: string
  flag: string
}

export interface GeoCity {
  name: string
  stateCode: string
  latitude: string
  longitude: string
}

const ARABIC_CITY_ALIASES: Record<string, string> = {
  'الرياض': 'riyadh',
  'جدة': 'jeddah',
  'مكة': 'mecca',
  'المدينة': 'medina',
  'الدمام': 'dammam',
  'الخبر': 'khobar',
  'القاهرة': 'cairo',
  'الإسكندرية': 'alexandria',
  'الاسكندرية': 'alexandria',
  'الجيزة': 'giza',
  'صنعاء': 'sanaa',
  'عدن': 'aden',
  'تعز': 'taiz',
  'الحديدة': 'hodeidah',
  'المكلا': 'mukalla',
  'دبي': 'dubai',
  'أبوظبي': 'abu dhabi',
  'ابوظبي': 'abu dhabi',
  'الشارقة': 'sharjah',
  'عمّان': 'amman',
  'عمان': 'amman',
  'إربد': 'irbid',
  'بغداد': 'baghdad',
  'البصرة': 'basra',
  'أربيل': 'erbil',
  'الرباط': 'rabat',
  'الدار البيضاء': 'casablanca',
  'مراكش': 'marrakech',
  'فاس': 'fes',
  'طنجة': 'tangier',
  'تونس': 'tunis',
  'الجزائر': 'algiers',
  'وهران': 'oran',
  'طرابلس': 'tripoli',
  'بنغازي': 'benghazi',
  'الخرطوم': 'khartoum',
  'بيروت': 'beirut',
  'دمشق': 'damascus',
  'حلب': 'aleppo',
  'الدوحة': 'doha',
  'المنامة': 'manama',
  'مسقط': 'muscat',
  'الكويت': 'kuwait',
  'إسطنبول': 'istanbul',
  'اسطنبول': 'istanbul',
  'أنقرة': 'ankara',
  'لندن': 'london',
  'باريس': 'paris',
  'برلين': 'berlin',
  'مدريد': 'madrid',
  'روما': 'rome',
  'نيويورك': 'new york',
}

function localizedCountryName(code: string, lang: string, fallback: string): string {
  return countriesI18n.getName(code, lang) ?? countriesI18n.getName(code, 'en') ?? fallback
}

export function getAllCountries(locale = 'ar'): GeoCountry[] {
  const lang = normalizeLocale(locale)
  return Country.getAllCountries()
    .map(c => ({
      code: c.isoCode,
      name: c.name,
      nameAr: localizedCountryName(c.isoCode, 'ar', c.name),
      nameLocalized: localizedCountryName(c.isoCode, lang, c.name),
      flag: c.flag,
    }))
    .sort((a, b) => a.nameLocalized.localeCompare(b.nameLocalized, lang))
}

export function getCitiesOfCountry(
  countryCode: string,
  query?: string,
  limit = 500,
): GeoCity[] {
  const code = countryCode.trim().toUpperCase()
  if (!Country.getCountryByCode(code)) return []

  const rawCities = City.getCitiesOfCountry(code) ?? []
  const sourceList: GeoCity[] =
    rawCities.length > 0
      ? rawCities.map(c => ({
          name: c.name,
          stateCode: c.stateCode,
          latitude: c.latitude ?? '',
          longitude: c.longitude ?? '',
        }))
      : (State.getStatesOfCountry(code) ?? []).map(s => ({
          name: s.name,
          stateCode: s.isoCode,
          latitude: s.latitude ?? '',
          longitude: s.longitude ?? '',
        }))

  const seen = new Set<string>()
  let unique: GeoCity[] = []
  for (const item of sourceList) {
    const key = item.name.trim().toLowerCase()
    if (!key || seen.has(key)) continue
    seen.add(key)
    unique.push(item)
  }

  if (query?.trim()) {
    const trimmed = query.trim()
    const rawQ = trimmed.toLowerCase()
    const aliasQ = ARABIC_CITY_ALIASES[trimmed] ?? ''
    unique = unique.filter(c => {
      const lower = c.name.toLowerCase()
      return lower.includes(rawQ) || (aliasQ ? lower.includes(aliasQ) : false)
    })
  }

  unique.sort((a, b) => a.name.localeCompare(b.name))
  return unique.slice(0, limit)
}

export function resolveCityCoords(
  countryCode: string | null | undefined,
  cityName: string | null | undefined,
): [number, number] | null {
  if (!cityName?.trim()) return null
  const raw = cityName.trim()
  const name = ARABIC_CITY_ALIASES[raw] ?? raw.toLowerCase()
  const code = countryCode?.trim().toUpperCase()

  if (code) {
    const match = (City.getCitiesOfCountry(code) ?? []).find(
      c => c.name.toLowerCase() === name,
    )
    if (match?.latitude && match?.longitude) {
      return [parseFloat(match.latitude), parseFloat(match.longitude)]
    }
  }

  const partial = (code ? City.getCitiesOfCountry(code) ?? [] : City.getAllCities())
    .find(c =>
      c.name.toLowerCase().includes(name) || name.includes(c.name.toLowerCase()),
    )
  if (partial?.latitude && partial?.longitude) {
    return [parseFloat(partial.latitude), parseFloat(partial.longitude)]
  }
  return null
}

export function getCountryLabel(code: string, locale = 'ar'): string {
  const c = Country.getCountryByCode(code.trim().toUpperCase())
  if (!c) return code
  return localizedCountryName(c.isoCode, normalizeLocale(locale), c.name)
}
