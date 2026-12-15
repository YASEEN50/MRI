'use client'

import { useEffect, useRef, useState } from 'react'
import { useSession } from 'next-auth/react'
import { useRouter } from 'next/navigation'
import type { Session } from 'next-auth'
import { Role } from '@prisma/client'
import {
  isPiBrowser,
  requestPiCookieAccess,
} from '@/lib/pi/pi-auth-client'

type Options = {
  redirectTo?: string
  roles?: Role[]
  onRoleMismatch?: string
}

function getRoleMismatchTarget(
  user: Session['user'],
  allowed: Role[] | undefined,
  fallback: string,
): string | null {
  if (!allowed || allowed.includes(user.role)) return null
  if (user.isOwnerPreview && allowed.includes(Role.OWNER)) {
    return user.role === Role.FACILITY ? '/dashboard/facility/overview' : '/dashboard/doctor'
  }
  return fallback
}

async function readAuthSession(): Promise<Session | null> {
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
      if (!res.ok) return null
      const data = (await res.json()) as Session | null
      return data?.user ? data : null
    } finally {
      window.clearTimeout(timer)
    }
  } catch {
    return null
  }
}

/** Pi iframe: fetch may see the session before useSession — retry before sending user to /login. */
async function resolvePiSession(
  update: () => Promise<Session | null>,
): Promise<Session | null> {
  await requestPiCookieAccess()

  for (let i = 0; i < 5; i++) {
    const fetched = await readAuthSession()
    if (fetched?.user) {
      try {
        await Promise.race([
          update(),
          new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 1200)),
        ])
      } catch {
        /* fallback session still works */
      }
      return fetched
    }

    await new Promise((r) => window.setTimeout(r, 300))
  }

  return null
}

/**
 * Wait for Pi cookie bootstrap + API session check, then redirect to login only if truly signed out.
 */
export function useRequireAuth(options: Options = {}) {
  const { redirectTo = '/login', roles, onRoleMismatch = '/' } = options
  const { data: session, status, update } = useSession()
  const router = useRouter()
  const [fallbackSession, setFallbackSession] = useState<Session | null>(null)
  const [checked, setChecked] = useState(false)
  const updateRef = useRef(update)
  const rolesRef = useRef(roles)
  const fallbackRef = useRef(fallbackSession)
  updateRef.current = update
  rolesRef.current = roles
  fallbackRef.current = fallbackSession
  const rolesKey = roles ? roles.join(',') : ''

  const effectiveSession = session ?? fallbackSession

  useEffect(() => {
    if (status === 'loading') return

    let active = true
    const allowedRoles = rolesRef.current

    ;(async () => {
      if (status === 'authenticated' && session?.user) {
        const mismatchTarget = getRoleMismatchTarget(session.user, allowedRoles, onRoleMismatch)
        if (mismatchTarget) {
          router.replace(mismatchTarget)
          return
        }
        if (active) {
          setFallbackSession(null)
          setChecked(true)
        }
        return
      }

      const existingFallback = fallbackRef.current
      if (existingFallback?.user) {
        const mismatchTarget = getRoleMismatchTarget(existingFallback.user, allowedRoles, onRoleMismatch)
        if (mismatchTarget) {
          router.replace(mismatchTarget)
          return
        }
        if (active) setChecked(true)
        return
      }

      if (isPiBrowser()) {
        const resolved = await resolvePiSession(() => updateRef.current())
        if (!active) return

        if (resolved?.user) {
          const mismatchTarget = getRoleMismatchTarget(resolved.user, allowedRoles, onRoleMismatch)
          if (mismatchTarget) {
            router.replace(mismatchTarget)
            return
          }
          setFallbackSession(resolved)
          setChecked(true)
          return
        }
      }

      if (active && status === 'unauthenticated' && !fallbackRef.current?.user) {
        router.replace(redirectTo)
        return
      }

      if (active) setChecked(true)
    })()

    return () => {
      active = false
    }
  }, [status, session, router, redirectTo, onRoleMismatch, rolesKey])

  const isAuthenticated =
    (status === 'authenticated' || !!fallbackSession?.user) && checked

  return {
    session: effectiveSession,
    status,
    isLoading: status === 'loading' || !checked,
    isAuthenticated,
  }
}
