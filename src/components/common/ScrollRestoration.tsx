'use client'

import { useEffect, useRef } from 'react'
import { usePathname, useSearchParams } from 'next/navigation'
import {
  isBackForwardNavigation,
  readScrollPosition,
  restoreScrollPosition,
  saveScrollPosition,
  scrollStorageKey,
  consumeScrollRestoreTarget,
  shouldRecordScroll,
  SCROLL_RESTORE_WINDOW_MS,
} from '@/lib/navigation/scroll-restoration'
import { recordNavRoute } from '@/lib/navigation/nav-history'

/**
 * Saves scroll position per route and restores it on back navigation
 * (browser / Pi Browser back, router.back, and the in-app back button).
 * Forward navigations (Link, router.push) still start at the top.
 *
 * The position is recorded continuously while the user is on the route and
 * once more on pointerdown/pagehide — never in effect cleanup, because by
 * then the next page has rendered and window.scrollY belongs to it.
 */
export default function ScrollRestoration() {
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const search = searchParams.toString()
  const routeKey = scrollStorageKey(pathname, search)

  const popStateRef = useRef(false)
  const firstRouteRef = useRef(true)
  const prevPathnameRef = useRef<string | null>(null)

  useEffect(() => {
    if (typeof window === 'undefined') return

    if ('scrollRestoration' in window.history) {
      window.history.scrollRestoration = 'manual'
    }

    const onPopState = () => {
      popStateRef.current = true
    }

    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [])

  useEffect(() => {
    const isFirstRoute = firstRouteRef.current
    firstRouteRef.current = false
    const samePathname = prevPathnameRef.current === pathname
    prevPathnameRef.current = pathname

    const restoreTarget = consumeScrollRestoreTarget()
    const navigationType = isFirstRoute
      ? (performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined)
          ?.type
      : undefined

    recordNavRoute(`${pathname}${search ? `?${search}` : ''}`, popStateRef.current)

    const wantsRestore =
      popStateRef.current ||
      restoreTarget === routeKey ||
      (isFirstRoute && isBackForwardNavigation(navigationType))
    popStateRef.current = false

    let cancelRestore: (() => void) | null = null
    let restoreUntil = 0
    let restoreTargetY: number | null = null

    if (wantsRestore) {
      const saved = readScrollPosition(routeKey)
      if (saved != null && saved > 0) {
        restoreTargetY = saved
        restoreUntil = Date.now() + SCROLL_RESTORE_WINDOW_MS
        cancelRestore = restoreScrollPosition(saved)
      }
    } else if (!samePathname) {
      // Forward navigation to a different page starts at the top. A
      // search-only change on the same page (filters etc.) keeps position.
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' as ScrollBehavior })
    }

    // Last position actually seen while this route was in the address bar.
    let lastY: number | null = null
    let saveTimer = 0

    const record = () => {
      if (!shouldRecordScroll(pathname, window.location.pathname)) return
      // While a restore is still expanding toward its target, intermediate
      // clamped positions must not overwrite the saved target.
      if (restoreTargetY != null && Date.now() < restoreUntil && window.scrollY < restoreTargetY - 2) {
        return
      }
      lastY = window.scrollY
      // Writing sessionStorage on every scroll frame janks the Pi Browser
      // webview. Persist once scrolling settles; pointerdown/pagehide and
      // effect cleanup below still capture the exact final spot.
      if (saveTimer) window.clearTimeout(saveTimer)
      saveTimer = window.setTimeout(() => {
        if (lastY != null) saveScrollPosition(routeKey, lastY)
      }, 150)
    }

    const recordNow = () => {
      if (!shouldRecordScroll(pathname, window.location.pathname)) return
      if (restoreTargetY != null && Date.now() < restoreUntil && window.scrollY < restoreTargetY - 2) {
        return
      }
      lastY = window.scrollY
      saveScrollPosition(routeKey, lastY)
    }

    const stopRestoreOnUserScroll = () => {
      if (cancelRestore) {
        cancelRestore()
        cancelRestore = null
        restoreUntil = 0
        restoreTargetY = null
      }
    }

    window.addEventListener('scroll', record, { passive: true })
    // Capture the exact spot before a tap navigates away, and before the
    // page is hidden/unloaded (Pi Browser back can be a full page load).
    window.addEventListener('pointerdown', recordNow, { capture: true, passive: true })
    window.addEventListener('pagehide', recordNow)
    window.addEventListener('wheel', stopRestoreOnUserScroll, { passive: true })
    // touchstart/pointerdown fire before the first scroll movement, so a
    // restore retry can never fight the user's finger mid-gesture.
    window.addEventListener('touchstart', stopRestoreOnUserScroll, { passive: true })
    window.addEventListener('pointerdown', stopRestoreOnUserScroll, { capture: true, passive: true })
    window.addEventListener('touchmove', stopRestoreOnUserScroll, { passive: true })
    window.addEventListener('keydown', stopRestoreOnUserScroll)

    return () => {
      window.removeEventListener('scroll', record)
      window.removeEventListener('pointerdown', recordNow, { capture: true })
      window.removeEventListener('pagehide', recordNow)
      window.removeEventListener('wheel', stopRestoreOnUserScroll)
      window.removeEventListener('touchstart', stopRestoreOnUserScroll)
      window.removeEventListener('pointerdown', stopRestoreOnUserScroll, { capture: true })
      window.removeEventListener('touchmove', stopRestoreOnUserScroll)
      window.removeEventListener('keydown', stopRestoreOnUserScroll)
      if (saveTimer) window.clearTimeout(saveTimer)
      if (cancelRestore) cancelRestore()
      // Save only what was recorded on this route — window.scrollY here
      // already belongs to the next page.
      if (lastY != null) saveScrollPosition(routeKey, lastY)
    }
  }, [pathname, routeKey, search])

  return null
}
