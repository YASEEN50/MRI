'use client'

import { usePathname } from 'next/navigation'
import { useTranslations } from 'next-intl'
import {
  instantRecoveryHref,
  isKnownAppRoute,
  staleRecoveryUrl,
} from '@/lib/navigation/stale-recovery-rules'

/**
 * Manual recovery on the 404 page — ALWAYS shown for known app
 * routes, including when the user is already on the exact correct
 * instant-consult path (the old version hid itself there, stranding
 * the user with only "back home" — seen in Pi Browser 2026-12-23).
 * Hard navigation (full document load, cache-busting) bypasses the
 * stale client router cache that produced the spurious 404.
 */
export default function NotFoundInstantRecovery() {
  const pathname = usePathname() ?? ''
  const tNav = useTranslations('nav')
  const tCommon = useTranslations('common')

  if (!isKnownAppRoute(pathname)) return null

  const instantHref = instantRecoveryHref(pathname)
  const target = instantHref ?? pathname

  return (
    <button
      type="button"
      onClick={() => {
        window.location.href = staleRecoveryUrl(
          target,
          instantHref ? '' : window.location.search,
          Date.now(),
        )
      }}
      className="inline-block px-6 py-3 mb-3 me-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-sm font-semibold transition-all shadow-lg shadow-emerald-600/30"
    >
      {instantHref ? tNav('instant_consult') : `🔄 ${tCommon('retry')}`}
    </button>
  )
}
