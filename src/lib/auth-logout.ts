'use client'

import { markExplicitLogout, requestPiCookieAccess } from '@/lib/pi/pi-auth-client'

/** POST pi-logout (clears Pi iframe cookies + revokes server session) then redirect to guest landing. */
export async function performLogout(redirectTo?: string): Promise<void> {
  markExplicitLogout()
  const target = redirectTo ?? '/pi.html?logged_out=1'
  const sep = target.includes('?') ? '&' : '?'
  const url = target.includes('logged_out') ? target : target + sep + 'logged_out=1'
  const landing = url.includes('pi.html') ? url : '/pi.html?logged_out=1'
  try {
    await requestPiCookieAccess()
    const res = await fetch('/api/auth/pi-logout', {
      method: 'POST',
      credentials: 'include',
      cache: 'no-store',
    })
    const data = await res.json().catch(() => null)
    const inner = data?.data ?? data
    window.location.replace(inner?.redirect ?? landing)
  } catch {
    window.location.replace(landing)
  }
}
