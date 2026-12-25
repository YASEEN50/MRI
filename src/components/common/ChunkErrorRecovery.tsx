'use client'

import { useEffect } from 'react'
import {
  CHUNK_RECOVERY_KEY,
  shouldRecoverFromChunkError,
} from '@/lib/navigation/stale-recovery-rules'
import { CHUNK_RECOVERY_ATTEMPTS_KEY } from '@/lib/navigation/hydration-guard-script'

declare global {
  interface Window {
    __MRI_HYDRATED__?: boolean
  }
}

/**
 * After a fresh deployment, a long-lived Pi Browser session (e.g.
 * one that sat in a Jitsi video call) can fail client navigation
 * with a stale chunk/RSC error. Reload once per cooldown to resync
 * with the current deployment instead of stranding the user.
 */
export default function ChunkErrorRecovery() {
  useEffect(() => {
    // Hydration succeeded: stand the pre-hydration guard down, reset
    // its attempt cap, and strip the recovery cache-buster from the
    // URL while preserving Next's history state (scroll/back).
    window.__MRI_HYDRATED__ = true
    try {
      sessionStorage.removeItem(CHUNK_RECOVERY_ATTEMPTS_KEY)
    } catch {}
    try {
      const url = new URL(window.location.href)
      if (url.searchParams.has('_mri_recover')) {
        url.searchParams.delete('_mri_recover')
        window.history.replaceState(window.history.state, '', url.toString())
      }
    } catch {}

    const recover = (message: string) => {
      let lastRecoveryAt: number | null = null
      try {
        const raw = sessionStorage.getItem(CHUNK_RECOVERY_KEY)
        lastRecoveryAt = raw ? Number(raw) : null
        if (lastRecoveryAt !== null && Number.isNaN(lastRecoveryAt)) {
          lastRecoveryAt = null
        }
      } catch {
        return
      }
      if (!shouldRecoverFromChunkError(message, lastRecoveryAt, Date.now())) {
        return
      }
      try {
        sessionStorage.setItem(CHUNK_RECOVERY_KEY, String(Date.now()))
      } catch {
        return
      }
      window.location.reload()
    }

    const onError = (event: ErrorEvent) => {
      recover(event.message ?? '')
    }
    const onRejection = (event: PromiseRejectionEvent) => {
      const reason = event.reason
      recover(reason instanceof Error ? reason.message : String(reason ?? ''))
    }

    window.addEventListener('error', onError)
    window.addEventListener('unhandledrejection', onRejection)
    return () => {
      window.removeEventListener('error', onError)
      window.removeEventListener('unhandledrejection', onRejection)
    }
  }, [])

  return null
}
