'use client'

import { useSession } from 'next-auth/react'
import { useTranslations } from 'next-intl'
import { useEffect, useRef, useState } from 'react'
import { isPiBrowser, requestPiCookieAccess } from '@/lib/pi/pi-auth-client'

async function fetchSessionUser(): Promise<boolean> {
  try {
    await requestPiCookieAccess()
    const controller = new AbortController()
    const timer = window.setTimeout(() => controller.abort(), 2000)
    try {
      const res = await fetch('/api/auth/session', {
        credentials: 'include',
        cache: 'no-store',
        signal: controller.signal,
      })
      if (!res.ok) return false
      const data = await res.json()
      return !!data?.user
    } finally {
      window.clearTimeout(timer)
    }
  } catch {
    return false
  }
}

/**
 * Pi Browser embeds the app in a cross-site iframe. Session reads here must
 * never prompt for cookie access (iOS repeats the prompt); partitioned
 * cookies carry the session, and only an explicit sign-in click may prompt.
 */
export function PiSessionGate({ children }: { children: React.ReactNode }) {
  const { status, update } = useSession()
  const t = useTranslations('piSessionGate')
  const [mounted, setMounted] = useState(false)
  const [inPi, setInPi] = useState(false)
  const [bootstrapped, setBootstrapped] = useState(true)
  const startedRef = useRef(false)
  const statusRef = useRef(status)
  const updateRef = useRef(update)
  statusRef.current = status
  updateRef.current = update

  useEffect(() => {
    setMounted(true)
    const pi = isPiBrowser()
    setInPi(pi)
    if (!pi || statusRef.current === 'authenticated') {
      setBootstrapped(true)
      return
    }
    if (startedRef.current) return
    startedRef.current = true
    setBootstrapped(false)

    let active = true
    const finish = () => {
      if (active) setBootstrapped(true)
    }
    const hardTimeout = window.setTimeout(finish, 3500)

    ;(async () => {
      try {
        for (let attempt = 0; attempt < 5; attempt++) {
          if (!active || statusRef.current === 'authenticated') break
          const hasSession = await fetchSessionUser()
          if (hasSession) {
            try {
              await Promise.race([
                updateRef.current(),
                new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 1200)),
              ])
            } catch {
              /* optional */
            }
            break
          }
          await new Promise((r) => window.setTimeout(r, 350))
        }
      } finally {
        window.clearTimeout(hardTimeout)
        finish()
      }
    })()

    return () => {
      active = false
      startedRef.current = false
      window.clearTimeout(hardTimeout)
    }
  }, [])

  useEffect(() => {
    if (status === 'authenticated') {
      setBootstrapped(true)
    }
  }, [status])

  const waiting = mounted && inPi && !bootstrapped

  if (waiting) {
    return (
      <div className="min-h-screen bg-[#0a0f1e] flex flex-col items-center justify-center gap-3">
        <div className="animate-spin w-8 h-8 border-2 border-emerald-500 border-t-transparent rounded-full" />
        <p className="text-slate-400 text-sm">{t('loadingSession')}</p>
      </div>
    )
  }

  return <>{children}</>
}
