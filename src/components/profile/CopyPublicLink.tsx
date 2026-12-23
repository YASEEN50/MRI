'use client'

import { useEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { absolutePublicProfileUrl, type PublicProfileRole } from '@/lib/profile/public-link'

interface Props {
  role: PublicProfileRole
  profileId: string | null | undefined
  /** Compact renders just the button; full also shows the link text. */
  variant?: 'full' | 'compact'
  className?: string
}

/**
 * "Copy my page link" for doctor / facility accounts.
 * Clipboard API first (works in Pi Browser on https), then a legacy
 * textarea fallback, then a selectable read-only field so the user can
 * copy manually when the clipboard is unavailable.
 */
export default function CopyPublicLink({ role, profileId, variant = 'full', className = '' }: Props) {
  const t = useTranslations('publicProfileLink')
  const [state, setState] = useState<'idle' | 'copied' | 'manual'>('idle')
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const inputRef = useRef<HTMLInputElement | null>(null)

  const url =
    typeof window !== 'undefined'
      ? absolutePublicProfileUrl(window.location.origin, role, profileId)
      : null

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current)
    }
  }, [])

  if (!url) return null

  async function copy() {
    let ok = false
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url!)
        ok = true
      }
    } catch {
      ok = false
    }
    if (!ok) {
      try {
        const ta = document.createElement('textarea')
        ta.value = url!
        ta.setAttribute('readonly', '')
        ta.style.position = 'fixed'
        ta.style.opacity = '0'
        document.body.appendChild(ta)
        ta.select()
        ta.setSelectionRange(0, ta.value.length)
        ok = document.execCommand('copy')
        document.body.removeChild(ta)
      } catch {
        ok = false
      }
    }
    if (ok) {
      setState('copied')
      if (timerRef.current) clearTimeout(timerRef.current)
      timerRef.current = setTimeout(() => setState('idle'), 2500)
    } else {
      setState('manual')
      requestAnimationFrame(() => {
        inputRef.current?.focus()
        inputRef.current?.select()
      })
    }
  }

  async function share() {
    // Native share sheet (WhatsApp / Telegram / ...) where available;
    // copy is the fallback, e.g. inside Pi Browser.
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: t('title'), text: t('shareText'), url: url! })
        return
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') return
      }
    }
    await copy()
  }

  const button = (
    <button
      type="button"
      onClick={() => void copy()}
      className={`px-4 py-2 rounded-xl text-xs font-semibold transition-all shrink-0 ${
        state === 'copied'
          ? 'bg-emerald-500/20 border border-emerald-400/40 text-emerald-300'
          : 'bg-white/5 hover:bg-white/10 border border-white/10 text-teal-300'
      }`}
      aria-live="polite"
    >
      {state === 'copied' ? `✓ ${t('copied')}` : `🔗 ${t('copy')}`}
    </button>
  )

  const shareButton = (
    <button
      type="button"
      onClick={() => void share()}
      className="px-4 py-2 rounded-xl text-xs font-semibold transition-all shrink-0 bg-emerald-600 hover:bg-emerald-500 text-white"
    >
      {`↗ ${t('share')}`}
    </button>
  )

  if (variant === 'compact' && state !== 'manual') {
    return (
      <span className={`inline-flex flex-wrap items-center gap-2 ${className}`}>
        {shareButton}
        {button}
      </span>
    )
  }

  return (
    <div className={`rounded-2xl p-4 bg-white/[0.03] border border-white/[0.08] ${className}`}>
      <p className="text-white font-semibold text-sm mb-1">{t('title')}</p>
      <p className="text-slate-400 text-xs mb-3">{t('desc')}</p>
      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={inputRef}
          type="text"
          readOnly
          value={url}
          dir="ltr"
          onFocus={(e) => e.target.select()}
          className="flex-1 min-w-[200px] bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-slate-300 text-xs"
          aria-label={t('title')}
        />
        {shareButton}
        {button}
      </div>
      {state === 'manual' && <p className="text-amber-300 text-xs mt-2">{t('copyManual')}</p>}
    </div>
  )
}
