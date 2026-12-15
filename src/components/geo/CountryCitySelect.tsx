'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useAppLocale } from '@/hooks/useAppLocale'

interface GeoCountry {
  code: string
  name: string
  nameAr: string
  nameLocalized?: string
  flag: string
}

interface GeoCity {
  name: string
  stateCode?: string
}

interface Props {
  country: string
  city: string
  onCountryChange: (code: string) => void
  onCityChange: (city: string) => void
  inputClassName?: string
  labelClassName?: string
  defaultCountry?: string
  required?: boolean
  disabled?: boolean
}

const DEFAULT_INPUT =
  'w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white text-sm focus:outline-none focus:border-blue-500/50 transition-all'

export default function CountrySelect({
  country,
  onCountryChange,
  inputClassName = DEFAULT_INPUT,
  labelClassName = 'block text-sm text-slate-300 mb-2',
  defaultCountry = 'SA',
  required,
  disabled,
}: Omit<Props, 'city' | 'onCityChange'>) {
  const { locale } = useAppLocale()
  const isAr = locale === 'ar'
  const [countries, setCountries] = useState<GeoCountry[]>([])
  const [filter, setFilter] = useState('')
  const [loading, setLoading] = useState(true)
  const appliedDefaultRef = useRef(false)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const res = await fetch(`/api/geo/countries?locale=${encodeURIComponent(locale)}`)
        const json = await res.json()
        if (!cancelled) setCountries(json.data ?? [])
      } catch {
        if (!cancelled) setCountries([])
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => { cancelled = true }
  }, [locale])

  useEffect(() => {
    if (appliedDefaultRef.current) return
    if (!country && defaultCountry && countries.length > 0) {
      appliedDefaultRef.current = true
      onCountryChange(defaultCountry)
    }
  }, [country, defaultCountry, countries.length, onCountryChange])

  const filtered = useMemo(() => {
    const q = filter.trim().toLowerCase()
    if (!q) return countries
    return countries.filter(
      c =>
        (c.nameLocalized ?? '').toLowerCase().includes(q) ||
        c.nameAr.includes(filter.trim()) ||
        c.name.toLowerCase().includes(q) ||
        c.code.toLowerCase().includes(q),
    )
  }, [countries, filter])

  return (
    <div>
      <label className={labelClassName}>
        {isAr ? 'الدولة' : 'Country'} {required && <span className="text-red-400">*</span>}
      </label>
      <input
        type="text"
        value={filter}
        onChange={e => setFilter(e.target.value)}
        placeholder={isAr ? 'ابحث عن دولة...' : 'Search country...'}
        disabled={disabled || loading}
        className={inputClassName + ' mb-2'}
      />
      <select
        value={country.toUpperCase()}
        onChange={e => onCountryChange(e.target.value)}
        disabled={disabled || loading}
        className={inputClassName}
      >
        <option value="" className="bg-slate-900">
          {loading ? (isAr ? 'جاري التحميل...' : 'Loading...') : (isAr ? 'اختر الدولة' : 'Select country')}
        </option>
        {filtered.map(c => (
          <option key={c.code} value={c.code} className="bg-slate-900">
            {c.flag} {c.nameLocalized || c.nameAr || c.name} ({c.code})
          </option>
        ))}
      </select>
    </div>
  )
}

export function CountryCitySelect({
  country,
  city,
  onCountryChange,
  onCityChange,
  inputClassName = DEFAULT_INPUT,
  labelClassName = 'block text-sm text-slate-300 mb-2',
  defaultCountry = 'SA',
  required,
  disabled,
}: Props) {
  const { locale } = useAppLocale()
  const isAr = locale === 'ar'
  const [countries, setCountries] = useState<GeoCountry[]>([])
  const [cities, setCities] = useState<GeoCity[]>([])
  const [countryFilter, setCountryFilter] = useState('')
  const [cityFilter, setCityFilter] = useState('')
  const [customCity, setCustomCity] = useState(false)
  const [loadingCountries, setLoadingCountries] = useState(true)
  const [loadingCities, setLoadingCities] = useState(false)
  const appliedDefaultRef = useRef(false)
  const prevCountryRef = useRef<string>('')
  const cityAbortRef = useRef<AbortController | null>(null)

  const normalizedCountry = country.trim().toUpperCase()

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const res = await fetch(`/api/geo/countries?locale=${encodeURIComponent(locale)}`)
        const json = await res.json()
        if (!cancelled) setCountries(json.data ?? [])
      } catch {
        if (!cancelled) setCountries([])
      } finally {
        if (!cancelled) setLoadingCountries(false)
      }
    })()
    return () => { cancelled = true }
  }, [locale])

  useEffect(() => {
    if (appliedDefaultRef.current) return
    if (!normalizedCountry && defaultCountry && countries.length > 0) {
      appliedDefaultRef.current = true
      onCountryChange(defaultCountry)
    }
  }, [normalizedCountry, defaultCountry, countries.length, onCountryChange])

  const loadCities = useCallback(async (code: string, q?: string) => {
    cityAbortRef.current?.abort()
    if (!code || code.length !== 2) {
      setCities([])
      setLoadingCities(false)
      return
    }
    const controller = new AbortController()
    cityAbortRef.current = controller
    setLoadingCities(true)
    try {
      const params = new URLSearchParams({ country: code, limit: '500' })
      if (q?.trim()) params.set('q', q.trim())
      const res = await fetch(`/api/geo/cities?${params}`, { signal: controller.signal })
      const json = await res.json()
      if (!controller.signal.aborted) {
        setCities(Array.isArray(json.data) ? json.data : [])
      }
    } catch (err) {
      if ((err as { name?: string })?.name !== 'AbortError') {
        setCities([])
      }
    } finally {
      if (!controller.signal.aborted) {
        setLoadingCities(false)
      }
    }
  }, [])

  useEffect(() => {
    if (customCity) return
    const countryChanged = prevCountryRef.current !== normalizedCountry
    prevCountryRef.current = normalizedCountry
    if (countryChanged) {
      setCities([])
      if (!normalizedCountry) {
        cityAbortRef.current?.abort()
        setLoadingCities(false)
        return
      }
      void loadCities(normalizedCountry, cityFilter)
      return
    }
    if (!normalizedCountry) return
    const timer = window.setTimeout(() => void loadCities(normalizedCountry, cityFilter), 250)
    return () => window.clearTimeout(timer)
  }, [normalizedCountry, cityFilter, customCity, loadCities])

  useEffect(() => () => {
    cityAbortRef.current?.abort()
  }, [])

  const filteredCountries = useMemo(() => {
    const q = countryFilter.trim().toLowerCase()
    if (!q) return countries
    return countries.filter(
      c =>
        (c.nameLocalized ?? '').toLowerCase().includes(q) ||
        c.nameAr.includes(countryFilter.trim()) ||
        c.name.toLowerCase().includes(q) ||
        c.code.toLowerCase().includes(q),
    )
  }, [countries, countryFilter])

  function handleCountryChange(code: string) {
    appliedDefaultRef.current = true
    cityAbortRef.current?.abort()
    setCities([])
    setCityFilter('')
    setCustomCity(false)
    onCountryChange(code)
    onCityChange('')
  }

  return (
    <div className="space-y-4">
      <div>
        <label className={labelClassName}>
          {isAr ? 'الدولة' : 'Country'} {required && <span className="text-red-400">*</span>}
        </label>
        <input
          type="text"
          value={countryFilter}
          onChange={e => setCountryFilter(e.target.value)}
          placeholder={isAr ? 'ابحث عن دولة...' : 'Search country...'}
          disabled={disabled || loadingCountries}
          className={inputClassName + ' mb-2'}
        />
        <select
          value={normalizedCountry}
          onChange={e => handleCountryChange(e.target.value)}
          disabled={disabled || loadingCountries}
          className={inputClassName}
        >
          <option value="" className="bg-slate-900">
            {loadingCountries ? (isAr ? 'جاري التحميل...' : 'Loading...') : (isAr ? 'اختر الدولة' : 'Select country')}
          </option>
          {filteredCountries.map(c => (
            <option key={c.code} value={c.code} className="bg-slate-900">
              {c.flag} {c.nameLocalized || c.nameAr || c.name}
            </option>
          ))}
        </select>
      </div>

      <div>
        <div className="flex items-center justify-between mb-2">
          <label className={labelClassName + ' mb-0'}>
            {isAr ? 'المدينة' : 'City'} {required && <span className="text-red-400">*</span>}
          </label>
          <button
            type="button"
            onClick={() => {
              setCustomCity(v => !v)
              if (!customCity) onCityChange('')
            }}
            className="text-xs text-blue-400 hover:text-blue-300 transition-colors"
          >
            {customCity
              ? (isAr ? '← اختر من القائمة' : '← Choose from list')
              : (isAr ? 'مدينة غير موجودة؟' : 'City not listed?')}
          </button>
        </div>

        {customCity ? (
          <input
            type="text"
            value={city}
            onChange={e => onCityChange(e.target.value)}
            placeholder={isAr ? 'اكتب اسم المدينة' : 'Enter city name'}
            disabled={disabled}
            className={inputClassName}
          />
        ) : (
          <>
            <input
              type="text"
              value={cityFilter}
              onChange={e => setCityFilter(e.target.value)}
              placeholder={
                normalizedCountry
                  ? (isAr ? 'ابحث عن مدينة (عربي أو إنجليزي)...' : 'Search city...')
                  : (isAr ? 'اختر الدولة أولاً' : 'Select country first')
              }
              disabled={disabled || !normalizedCountry}
              className={inputClassName + ' mb-2'}
            />
            <select
              value={city}
              onChange={e => onCityChange(e.target.value)}
              disabled={disabled || !normalizedCountry || loadingCities}
              className={inputClassName}
            >
              <option value="" className="bg-slate-900">
                {!normalizedCountry
                  ? (isAr ? 'اختر الدولة أولاً' : 'Select country first')
                  : loadingCities
                    ? (isAr ? 'جاري تحميل المدن...' : 'Loading cities...')
                    : cities.length === 0
                      ? (isAr ? 'لا توجد نتائج — استخدم «مدينة غير موجودة»' : 'No results — use manual entry')
                      : (isAr ? 'اختر المدينة' : 'Select city')}
              </option>
              {cities.map((c, idx) => (
                <option key={`${c.name}-${idx}`} value={c.name} className="bg-slate-900">
                  {c.name}
                </option>
              ))}
            </select>
            {!loadingCities && normalizedCountry && cities.length >= 500 && (
              <p className="text-slate-500 text-xs mt-1">
                {isAr ? 'عرض أول 500 نتيجة — استخدم البحث لتضييق النتائج' : 'Showing top 500 cities — use search to filter'}
              </p>
            )}
          </>
        )}
      </div>
    </div>
  )
}
