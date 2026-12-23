'use client'

import { useEffect } from 'react'
import { usePathname } from 'next/navigation'
import {
  shouldAutoRecoverFrom404,
  staleRecoveryKey,
} from '@/lib/navigation/stale-recovery-rules'

/**
 * Mounted on the 404 page. If the 404 rendered for a route that
 * actually exists (stale router cache after a deployment, seen in
 * Pi Browser after a Jitsi call), hard-reload that exact URL once
 * per session to resync with the current deployment. Genuine
 * unknown URLs are left untouched.
 */
export default function StaleNavigationRecovery() {
  const pathname = usePathname() ?? ''

  useEffect(() => {
    if (!pathname) return
    let alreadyTried = false
    try {
      alreadyTried = sessionStorage.getItem(staleRecoveryKey(pathname)) === '1'
    } catch {
      return
    }
    if (!shouldAutoRecoverFrom404(pathname, alreadyTried)) return
    try {
      sessionStorage.setItem(staleRecoveryKey(pathname), '1')
    } catch {
      return
    }
    window.location.replace(pathname + window.location.search)
  }, [pathname])

  return null
}
