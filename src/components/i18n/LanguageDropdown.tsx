'use client'

import { useEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { LOCALE_OPTIONS, getLocaleMeta, type AppLocale } from '@/i18n/locales'
import { useSwitchLocale } from '@/components/i18n/ClientLocaleProvider'

function GlobeIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg
      className={className}
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth={1.8}
      aria-hidden="true"
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M12 21a9.004 9.004 0 008.716-6.747M12 21a9.004 9.004 0 01-8.716-6.747M12 21c2.485 0 4.5-4.03 4.5-9S14.485 3 12 3m0 18c-2.485 0-4.5-4.03-4.5-9S9.515 3 12 3m0 0a8.997 8.997 0 017.843 4.582M12 3a8.997 8.997 0 00-7.843 4.582m15.686 0A11.953 11.953 0 0112 10.5c-2.998 0-5.74-1.1-7.843-2.918m15.686 0A8.959 8.959 0 0121 12c0 .778-.099 1.533-.284 2.253m0 0A17.919 17.919 0 0112 16.5c-3.162 0-6.133-.815-8.716-2.247m0 0A9.015 9.015 0 013 12c0-1.605.42-3.113 1.157-4.418"
      />
    </svg>
  )
}

/**
 * Language switcher as a single dropdown (globe + current language + chevron).
 * variant:
 * - prominent: clear dropdown for the first screen
 * - compact: small globe button for a corner (login / signup / navbar)
 * - settings: full-width row for settings pages
 */
export function LanguageDropdown({
  variant = 'compact',
}: {
  variant?: 'prominent' | 'compact' | 'settings'
}) {
  const t = useTranslations('nav')
  const { activeLocale, switching, changeLocale } = useSwitchLocale()
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const active = getLocaleMeta(activeLocale)
  const isRTL = active.dir === 'rtl'

  useEffect(() => {
    if (!open) return
    function onDocClick(e: MouseEvent) {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false)
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onDocClick)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDocClick)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  async function select(code: AppLocale) {
    setOpen(false)
    if (code !== activeLocale) await changeLocale(code)
  }

  const buttonClass =
    variant === 'prominent'
      ? 'inline-flex items-center gap-2 px-4 py-2.5 rounded-full text-sm font-semibold border border-emerald-400/50 bg-emerald-500/15 text-emerald-100 hover:bg-emerald-500/25 transition-all disabled:opacity-60 shadow-sm'
      : variant === 'settings'
        ? 'flex w-full items-center justify-between gap-2 px-4 py-3 rounded-xl text-sm font-medium border border-white/10 bg-white/[0.04] text-slate-200 hover:bg-white/[0.08] transition-all disabled:opacity-60'
        : 'inline-flex items-center gap-1.5 px-2 sm:px-2.5 py-1.5 rounded-full text-xs font-medium border border-white/10 bg-white/[0.06] text-slate-300 hover:bg-white/[0.12] hover:text-white transition-all disabled:opacity-60'

  return (
    <div ref={rootRef} className="relative inline-block">
      <button
        type="button"
        disabled={switching}
        onClick={() => setOpen(v => !v)}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={t('language')}
        className={buttonClass}
      >
        <GlobeIcon className={variant === 'compact' ? 'w-4 h-4' : 'w-5 h-5'} />
        <span
          aria-hidden="true"
          className={variant === 'compact' ? 'hidden min-[480px]:inline' : undefined}
        >
          {active.flag}
        </span>
        <span className={variant === 'compact' ? 'hidden min-[480px]:inline' : undefined}>
          {active.nativeLabel}
        </span>
        <span aria-hidden="true" className={`text-[10px] opacity-70 transition-transform ${open ? 'rotate-180' : ''}`}>
          ▾
        </span>
      </button>
      {open && (
        <div
          role="listbox"
          aria-label={t('language')}
          className={`absolute top-full mt-2 w-48 max-w-[80vw] rounded-xl border border-white/10 bg-[#0f172a] shadow-2xl overflow-hidden z-50 py-1 ${
            variant === 'settings' ? 'start-0' : isRTL ? 'left-0' : 'right-0'
          }`}
        >
          {LOCALE_OPTIONS.map(opt => {
            const isActive = opt.code === activeLocale
            return (
              <button
                key={opt.code}
                type="button"
                role="option"
                aria-selected={isActive}
                disabled={switching}
                onClick={() => void select(opt.code)}
                className={`w-full flex items-center justify-between gap-2 px-3.5 py-2.5 text-sm transition-all disabled:opacity-60 ${
                  isActive
                    ? 'bg-emerald-500/15 text-emerald-100 font-semibold'
                    : 'text-slate-300 hover:bg-white/[0.06] hover:text-white'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <span aria-hidden="true">{opt.flag}</span>
                  <span>{opt.nativeLabel}</span>
                </span>
                {isActive && <span className="text-emerald-400" aria-hidden="true">✓</span>}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
