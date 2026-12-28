'use client'

import { resolvePostLoginPath } from '@/lib/pi/pi-post-login-path'
import { resolvePiSandbox } from '@/lib/pi/sandbox-detect'
import { PI_AUTH_SCOPES } from '@/lib/pi/pi-scopes'
import { resolveIncompletePiPayment, flushPendingIncompletePayments } from '@/lib/pi/resolve-incomplete-payment'
import { createStorageAccessRequester } from '@/lib/pi/storage-access'

export const PI_SKIP_AUTO_LOGIN_KEY = 'pi_skip_auto_login'
export const PI_EXPLICIT_LOGOUT_KEY = 'pi_explicit_logout'
export const PI_GUEST_COOKIE = 'pi_guest'

let initSandbox: boolean | null = null

function readGuestCookie(): boolean {
  if (typeof document === 'undefined') return false
  try {
    const m = document.cookie.match(/(?:^|;\s*)pi_guest=([^;]*)/)
    return m !== null && decodeURIComponent(m[1]) === '1'
  } catch {
    return false
  }
}

function setGuestCookie(): void {
  if (typeof document === 'undefined') return
  try {
    const secure = location.protocol === 'https:'
    const base = `${PI_GUEST_COOKIE}=1; Path=/; Max-Age=${60 * 60 * 24 * 365}`
    document.cookie = `${base}${secure ? '; Secure; SameSite=None; Partitioned' : '; SameSite=Lax'}`
  } catch { /* ignore */ }
}

function clearGuestCookie(): void {
  if (typeof document === 'undefined') return
  try {
    const secure = location.protocol === 'https:'
    const base = `${PI_GUEST_COOKIE}=; Path=/; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT`
    document.cookie = `${base}${secure ? '; Secure; SameSite=None; Partitioned' : '; SameSite=Lax'}`
  } catch { /* ignore */ }
}

/** Heuristics: Pi Browser WebView, sandbox iframe, or native Pi SDK present */
export function isPiBrowser(): boolean {
  if (typeof window === 'undefined') return false

  if (typeof window.Pi !== 'undefined') return true

  const ua = navigator.userAgent.toLowerCase()
  if (/pibrowser|pi browser|pinetwork|minepi|pi app|pi\s+browser/i.test(ua)) return true

  try {
    const ref = (document.referrer || '').toLowerCase()
    if (/minepi\.com|pi\.network|sandbox\.minepi/.test(ref)) return true
  } catch { /* ignore */ }

  // Pi Browser embeds apps in a cross-origin iframe from minepi.com
  try {
    if (window.self !== window.top) {
      const ref = (document.referrer || '').toLowerCase()
      if (ref === '' || /minepi|pi\.network/.test(ref)) return true
    }
  } catch {
    // cross-origin parent — typical Pi embed
    return true
  }

  return false
}

/** Wait until Pi SDK is available (native inject or script load) */
export async function isPiBrowserReady(timeoutMs = 12_000): Promise<boolean> {
  try {
    await waitForPiSdk(timeoutMs)
    return typeof window.Pi !== 'undefined'
  } catch {
    return isPiBrowser()
  }
}

export function markExplicitLogout(): void {
  try {
    sessionStorage.setItem(PI_SKIP_AUTO_LOGIN_KEY, '1')
    localStorage.setItem(PI_EXPLICIT_LOGOUT_KEY, '1')
    setGuestCookie()
  } catch {}
}

export function clearExplicitLogout(): void {
  try {
    sessionStorage.removeItem(PI_SKIP_AUTO_LOGIN_KEY)
    localStorage.removeItem(PI_EXPLICIT_LOGOUT_KEY)
    clearGuestCookie()
  } catch {}
  clearPiSessionRedirectLoop()
}

export function shouldSkipPiAutoLogin(): boolean {
  try {
    if (readGuestCookie()) return true
    if (localStorage.getItem(PI_EXPLICIT_LOGOUT_KEY) === '1') return true
    return sessionStorage.getItem(PI_SKIP_AUTO_LOGIN_KEY) === '1'
  } catch { return false }
}

const requestStorageAccessOnce = createStorageAccessRequester()

/**
 * Cookie access in the Pi iframe. Automatic callers (session reads,
 * retries, logout) must not prompt: only an explicit sign-in click may
 * pass explicit=true, and even then it prompts at most once per page
 * load and only when hasStorageAccess() is false.
 */
async function requestCookieAccess(explicit = false): Promise<void> {
  if (typeof document === 'undefined') return
  await requestStorageAccessOnce(document, explicit)
}

export async function requestPiCookieAccess(explicit = false): Promise<void> {
  await requestCookieAccess(explicit)
}

const PI_SESSION_LOOP_KEY = 'pi_session_redirect_count'

export function markPiSessionRedirect(): void {
  try {
    const count = parseInt(sessionStorage.getItem(PI_SESSION_LOOP_KEY) ?? '0', 10) + 1
    sessionStorage.setItem(PI_SESSION_LOOP_KEY, String(count))
  } catch { /* ignore */ }
}

export function clearPiSessionRedirectLoop(): void {
  try { sessionStorage.removeItem(PI_SESSION_LOOP_KEY) } catch { /* ignore */ }
}

export function shouldBlockPiDashboardRedirect(): boolean {
  try {
    const count = parseInt(sessionStorage.getItem(PI_SESSION_LOOP_KEY) ?? '0', 10)
    return count >= 2
  } catch {
    return false
  }
}

async function waitForPiSdk(timeoutMs = 8000): Promise<void> {
  const started = Date.now()
  while (!window.Pi) {
    if (Date.now() - started > timeoutMs) {
      throw new Error('PI_SDK_UNAVAILABLE')
    }
    await new Promise(r => setTimeout(r, 100))
  }
}

async function withTimeout<T>(promise: Promise<T>, ms: number, code: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new Error(code)), ms)
      }),
    ])
  } finally {
    if (timer) clearTimeout(timer)
  }
}

/** await Pi.init fully before authenticate (username + payments + wallet_address scopes) */
export async function initPiSdk(forcedSandbox?: boolean): Promise<void> {
  await waitForPiSdk(15_000)
  const sandbox = forcedSandbox ?? await resolvePiSandbox()
  if (initSandbox === sandbox) return
  initSandbox = sandbox
  await Promise.resolve(window.Pi!.init({ version: '2.0', sandbox }))
}

export async function authenticateWithPi(): Promise<PiAuthResult> {
  try {
    await initPiSdk()
    return await withTimeout(
      Promise.resolve(window.Pi!.authenticate([...PI_AUTH_SCOPES], resolveIncompletePiPayment)),
      30_000,
      'PI_AUTH_TIMEOUT',
    )
  } catch (err) {
    // The sandbox:true retry is only for the desktop sandbox
    // environment; inside Pi Browser (*.pinet.com) it would stick for
    // the rest of the session and break payments, so never retry there.
    const inPiBrowser = /\.pinet\.com$/i.test(window.location.hostname)
    if (err instanceof Error && err.message === 'PI_AUTH_TIMEOUT' && initSandbox === false && !inPiBrowser) {
      initSandbox = null
      await initPiSdk(true)
      return window.Pi!.authenticate([...PI_AUTH_SCOPES], resolveIncompletePiPayment)
    }
    throw err
  }
}

async function readAuthSession(): Promise<{
  user?: { role?: string; isProfileComplete?: boolean }
} | null> {
  try {
    await requestCookieAccess()
    const res = await fetch('/api/auth/session', { credentials: 'include', cache: 'no-store' })
    if (!res.ok) return null
    return await res.json()
  } catch {
    return null
  }
}

function mapPiSignInError(code: string | undefined): string {
  if (code === 'INVALID_PI_TOKEN' || code === 'MISSING_PI_TOKEN') {
    return 'فشل التحقق من Pi — افتح التطبيق داخل Pi Browser ووافق على المصادقة'
  }
  if (code === 'ACCOUNT_DISABLED') {
    return 'تم تعليق هذا الحساب'
  }
  if (code === 'SERVER_MISCONFIGURED') {
    return 'خطأ إعداد الخادم — تواصل مع الدعم'
  }
  return 'فشل التحقق من حساب Pi. يرجى المحاولة مرة أخرى'
}

async function exchangePiTokenForSession(
  accessToken: string,
  options?: { roleOnCreate?: 'CLIENT' | 'DOCTOR' | 'FACILITY' },
): Promise<{ ok: boolean; error?: string; redirectPath?: string }> {
  await requestCookieAccess()
  const res = await fetch('/api/auth/pi-session', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      accessToken,
      ...(options?.roleOnCreate ? { role: options.roleOnCreate } : {}),
    }),
  })
  const data = await res.json()
  const inner = data.data as {
    error?: boolean
    code?: string
    message?: string
    redirectPath?: string
    mfaRequired?: boolean
  }

  if (!res.ok || !data.success || inner?.error) {
    return { ok: false, error: inner?.message || mapPiSignInError(inner?.code) }
  }

  const redirectPath = inner.redirectPath ?? '/dashboard'
  await requestCookieAccess()
  const session = await readAuthSession()
  const target = session?.user ? resolvePostLoginPath(session) : redirectPath

  if (typeof window !== 'undefined') {
    window.location.replace(target)
  }

  return { ok: true, redirectPath: target }
}

/** Paths where we resume an existing session on load */
function isPiEntryPath(): boolean {
  if (typeof window === 'undefined') return false
  const p = window.location.pathname
  return (
    p === '/' ||
    p === '/login' ||
    p === '/register' ||
    p === '/pi.html' ||
    p === '/pi-login.html'
  )
}

/** On load: redirect if session exists on entry pages only (never after explicit logout). */
export async function runPiAuthOnLoad(): Promise<'redirecting' | 'idle'> {
  if (!isPiEntryPath()) return 'idle'
  if (shouldSkipPiAutoLogin()) {
    try {
      await fetch('/api/auth/pi-logout', { method: 'POST', credentials: 'include', cache: 'no-store' })
    } catch { /* ignore */ }
  }
  return 'idle'
}

export async function signInWithPiNetwork(
  _callbackUrl = '/',
  options?: { roleOnCreate?: 'CLIENT' | 'DOCTOR' | 'FACILITY' },
): Promise<{
  ok: boolean
  error?: string
  redirectPath?: string
}> {
  // Explicit sign-in click: the one place a cookie prompt may appear.
  await requestCookieAccess(true)
  const ready = await isPiBrowserReady()
  if (!ready) {
    return { ok: false, error: 'Pi Browser غير متوفر. افتح التطبيق داخل Pi Browser' }
  }

  try {
    clearExplicitLogout()
    const authResult = await authenticateWithPi()
    const sessionResult = await exchangePiTokenForSession(authResult.accessToken, options)
    if (sessionResult.ok) {
      await flushPendingIncompletePayments(authResult.accessToken)
    }
    return sessionResult
  } catch (err) {
    console.error('[Pi Auth]', err)
    return { ok: false, error: 'حدث خطأ أثناء التحقق من Pi Network' }
  }
}
