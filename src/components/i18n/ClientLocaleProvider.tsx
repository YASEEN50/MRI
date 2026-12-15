'use client'

import { createContext, useCallback, useContext, useEffect, useState } from 'react'
import { NextIntlClientProvider } from 'next-intl'
import { useRouter } from 'next/navigation'
import {
  type AppLocale,
  LOCALE_STORAGE_KEY,
  getLocaleMeta,
  normalizeLocale,
} from '@/i18n/locales'

interface LocaleContextValue {
  activeLocale: AppLocale
  switching: boolean
  changeLocale: (next: AppLocale) => Promise<void>
}

const LocaleContext = createContext<LocaleContextValue>({
  activeLocale: 'ar',
  switching: false,
  changeLocale: async () => {},
})

export function useSwitchLocale() {
  return useContext(LocaleContext)
}

async function loadMessagesBundle(locale: AppLocale): Promise<Record<string, unknown>> {
  switch (locale) {
    case 'ar':
      return (await import('@/messages/ar.json')).default
    case 'en':
      return (await import('@/messages/en.json')).default
    case 'fr':
      return (await import('@/messages/fr.json')).default
    case 'es':
      return (await import('@/messages/es.json')).default
    case 'de':
      return (await import('@/messages/de.json')).default
    case 'tr':
      return (await import('@/messages/tr.json')).default
    case 'ru':
      return (await import('@/messages/ru.json')).default
    case 'zh':
      return (await import('@/messages/zh.json')).default
  }
}

function writeClientLocaleCookie(locale: AppLocale) {
  if (typeof document === 'undefined') return
  const isHttps = typeof window !== 'undefined' && window.location.protocol === 'https:'
  const flags = isHttps ? ';SameSite=None;Secure' : ';SameSite=Lax'
  document.cookie = `locale=${locale};path=/;max-age=31536000${flags}`
}

function applyHtmlDirection(locale: AppLocale) {
  if (typeof document === 'undefined') return
  const meta = getLocaleMeta(locale)
  document.documentElement.lang = meta.code
  document.documentElement.dir = meta.dir
}

export function ClientLocaleProvider({
  initialLocale,
  initialMessages,
  children,
}: {
  initialLocale: string
  initialMessages: Record<string, unknown>
  children: React.ReactNode
}) {
  const router = useRouter()
  const normalizedInitial = normalizeLocale(initialLocale)
  const [activeLocale, setActiveLocale] = useState<AppLocale>(normalizedInitial)
  const [messages, setMessages] = useState<Record<string, unknown>>(initialMessages)
  const [switching, setSwitching] = useState(false)

  useEffect(() => {
    const savedRaw =
      typeof window !== 'undefined' ? window.localStorage.getItem(LOCALE_STORAGE_KEY) : null
    if (savedRaw && normalizeLocale(savedRaw) !== normalizedInitial) return
    setActiveLocale(normalizedInitial)
    setMessages(initialMessages)
    applyHtmlDirection(normalizedInitial)
  }, [normalizedInitial, initialMessages])

  useEffect(() => {
    if (typeof window === 'undefined') return
    const savedRaw = window.localStorage.getItem(LOCALE_STORAGE_KEY)
    if (!savedRaw) return
    const saved = normalizeLocale(savedRaw)
    if (saved === normalizedInitial) return
    let active = true
    ;(async () => {
      try {
        const bundle = await loadMessagesBundle(saved)
        if (!active) return
        setActiveLocale(saved)
        setMessages(bundle)
        applyHtmlDirection(saved)
        writeClientLocaleCookie(saved)
        void fetch('/api/locale', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ locale: saved }),
        })
      } catch {
        /* ignore load error */
      }
    })()
    return () => {
      active = false
    }
  }, [normalizedInitial])

  const changeLocale = useCallback(
    async (rawNext: AppLocale) => {
      const next = normalizeLocale(rawNext)
      setSwitching(true)
      try {
        if (typeof window !== 'undefined') {
          window.localStorage.setItem(LOCALE_STORAGE_KEY, next)
        }
        writeClientLocaleCookie(next)
        applyHtmlDirection(next)
        const [bundle] = await Promise.all([
          loadMessagesBundle(next),
          fetch('/api/locale', {
            method: 'POST',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ locale: next }),
          }).catch(() => null),
        ])
        setActiveLocale(next)
        setMessages(bundle)
        router.refresh()
      } finally {
        setSwitching(false)
      }
    },
    [router],
  )

  return (
    <LocaleContext.Provider value={{ activeLocale, switching, changeLocale }}>
      <NextIntlClientProvider locale={activeLocale} messages={messages}>
        {children}
      </NextIntlClientProvider>
    </LocaleContext.Provider>
  )
}
