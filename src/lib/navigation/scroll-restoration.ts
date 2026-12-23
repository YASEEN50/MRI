const SCROLL_PREFIX = 'scroll-pos:'
const SCROLL_RESTORE_NEXT_KEY = 'scroll-restore-next'

export function scrollStorageKey(pathname: string, search: string): string {
  return `${SCROLL_PREFIX}${pathname}${search ? `?${search}` : ''}`
}

/**
 * A scroll event may only be recorded for the route that is still in the
 * address bar. During navigation Next.js renders the new page and scrolls it
 * to the top before the previous route's effect cleanup runs, so recording
 * `window.scrollY` unconditionally would overwrite the position the user
 * left behind with 0 — the exact bug that sent "back" to the top.
 */
export function shouldRecordScroll(routePathname: string, locationPathname: string): boolean {
  return routePathname === locationPathname
}

/** True when the document itself was loaded via browser back/forward. */
export function isBackForwardNavigation(type: string | undefined): boolean {
  return type === 'back_forward'
}

/** Mark destination route to restore scroll after router.push back navigation. */
export function markScrollRestoreOnNextNav(pathname: string, search: string): void {
  try {
    sessionStorage.setItem(SCROLL_RESTORE_NEXT_KEY, scrollStorageKey(pathname, search))
  } catch {
    /* ignore */
  }
}

export function consumeScrollRestoreTarget(): string | null {
  try {
    const key = sessionStorage.getItem(SCROLL_RESTORE_NEXT_KEY)
    sessionStorage.removeItem(SCROLL_RESTORE_NEXT_KEY)
    return key
  } catch {
    return null
  }
}

export function saveScrollPosition(key: string, y: number): void {
  try {
    sessionStorage.setItem(key, String(Math.max(0, Math.round(y))))
  } catch {
    /* ignore quota / private mode */
  }
}

export function readScrollPosition(key: string): number | null {
  try {
    const raw = sessionStorage.getItem(key)
    if (raw == null) return null
    const n = parseInt(raw, 10)
    return Number.isFinite(n) ? n : null
  } catch {
    return null
  }
}

const RESTORE_DELAYS = [50, 150, 400, 800, 1200]

/**
 * Retry scroll restore while async content expands the page.
 * Returns a cancel function so a user who starts scrolling (or a route
 * change) is never yanked back to the restored position.
 */
export function restoreScrollPosition(y: number): () => void {
  const apply = () => window.scrollTo({ top: y, left: 0, behavior: 'instant' as ScrollBehavior })
  apply()
  const raf = requestAnimationFrame(apply)
  const timers = RESTORE_DELAYS.map((delay) => window.setTimeout(apply, delay))
  return () => {
    cancelAnimationFrame(raf)
    for (const timer of timers) window.clearTimeout(timer)
  }
}

export const SCROLL_RESTORE_WINDOW_MS = RESTORE_DELAYS[RESTORE_DELAYS.length - 1] + 100
