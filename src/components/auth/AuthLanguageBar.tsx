'use client'

import { LOCALE_OPTIONS } from '@/i18n/locales'
import { useSwitchLocale } from '@/components/i18n/ClientLocaleProvider'

export function AuthLanguageBar() {
  const { activeLocale, switching, changeLocale } = useSwitchLocale()

  return (
    <div
      className="flex flex-wrap items-center justify-center gap-1.5 mb-5"
      role="group"
      aria-label="Language"
    >
      {LOCALE_OPTIONS.map((opt) => {
        const active = opt.code === activeLocale
        return (
          <button
            key={opt.code}
            type="button"
            disabled={switching}
            onClick={() => void changeLocale(opt.code)}
            aria-pressed={active}
            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full text-xs font-medium border transition-all disabled:opacity-60 ${
              active
                ? 'bg-emerald-500/20 border-emerald-400/60 text-emerald-200 shadow-sm'
                : 'bg-white/[0.06] border-white/10 text-slate-300 hover:bg-white/[0.12] hover:text-white'
            }`}
          >
            <span aria-hidden="true">{opt.flag}</span>
            <span>{opt.nativeLabel}</span>
          </button>
        )
      })}
    </div>
  )
}
