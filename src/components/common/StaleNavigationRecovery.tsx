'use client'

import { useEffect } from 'react'
import { usePathname } from 'next/navigation'
import {
  nextStaleRecoveryState,
  parseStaleRecoveryState,
  shouldAutoRecoverFrom404,
  staleRecoveryKey,
  staleRecoveryUrl,
  STALE_RECOVERY_PARAM,
} from '@/lib/navigation/stale-recovery-rules'

/**
 * Mounted on the 404 page. If the 404 rendered for a route that
 * actually exists (stale router cache after a deployment, seen in
 * Pi Browser after a Jitsi call), hard-reload a cache-busting URL
 * for that exact path — with a cooldown and attempt cap, not the
 * old once-per-session flag that stranded long-lived sessions.
 * Genuine unknown URLs are left untouched.
 */
export default function StaleNavigationRecovery() {
  const pathname = usePathname() ?? ''

  useEffect(() => {
    if (!pathname) return
    let state
    try {
      state = parseStaleRecoveryState(
        sessionStorage.getItem(staleRecoveryKey(pathname)),
      )
    } catch {
      return
    }
    const now = Date.now()
    if (!shouldAutoRecoverFrom404(pathname, state, now)) return
    try {
      sessionStorage.setItem(
        staleRecoveryKey(pathname),
        JSON.stringify(nextStaleRecoveryState(state, now)),
      )
    } catch {
      return
    }
    window.location.replace(staleRecoveryUrl(pathname, window.location.search, now))
  }, [pathname])

  return null
}

/**
 * Mounted on the instant-consult pages themselves: a successful load
 * clears the recovery state for that path (so a later deployment can
 * auto-recover again in the same long-lived Pi Browser session) and
 * strips the cache-busting recovery param from the URL.
 */
export function ClearStaleRecoveryOnMount({ pathname }: { pathname: string }) {
  useEffect(() => {
    try {
      sessionStorage.removeItem(staleRecoveryKey(pathname))
    } catch {
      /* storage unavailable — recovery cap still protects */
    }
    try {
      const url = new URL(window.location.href)
      if (url.searchParams.has(STALE_RECOVERY_PARAM)) {
        url.searchParams.delete(STALE_RECOVERY_PARAM)
        window.history.replaceState(null, '', url.pathname + url.search + url.hash)
      }
    } catch {
      /* non-fatal */
    }
  }, [pathname])

  return null
}
