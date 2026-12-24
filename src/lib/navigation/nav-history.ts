/**
 * In-app navigation stack (sessionStorage) so the semantic back button can
 * behave like a real back:
 * - If the previous in-app route IS the back target, use router.back()
 *   (browser/Pi history and scroll position line up exactly).
 * - Otherwise router.replace() to the parent, so browser/Pi back afterwards
 *   does not bounce forward into the detail page again (push created that
 *   loop: detail -> push parent -> browser back -> detail -> ...).
 * Deep links have an empty stack and simply replace to the parent.
 */
import { markScrollRestoreOnNextNav } from '@/lib/navigation/scroll-restoration'

const NAV_STACK_KEY = 'mri-nav-stack'
const MAX_STACK = 50

export function nextNavStack(stack: string[], route: string, viaPop: boolean): string[] {
  if (!route || stack[stack.length - 1] === route) return stack
  if (viaPop) {
    const idx = stack.lastIndexOf(route)
    if (idx >= 0) return stack.slice(0, idx + 1)
  }
  return [...stack, route].slice(-MAX_STACK)
}

export function previousNavRoute(stack: string[], current: string): string | null {
  if (stack.length === 0) return null
  if (stack[stack.length - 1] === current) return stack[stack.length - 2] ?? null
  return stack[stack.length - 1] ?? null
}

function readStack(): string[] {
  try {
    const raw = sessionStorage.getItem(NAV_STACK_KEY)
    const parsed: unknown = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}

export function recordNavRoute(route: string, viaPop: boolean): void {
  try {
    sessionStorage.setItem(NAV_STACK_KEY, JSON.stringify(nextNavStack(readStack(), route, viaPop)))
  } catch {
    /* ignore quota / private mode */
  }
}

interface BackRouter {
  back: () => void
  replace: (href: string) => void
}

/** Navigate to a semantic parent without creating a history loop. */
export function navigateBack(router: BackRouter, href: string, currentRoute: string): void {
  const [path, query = ''] = href.split('?')
  const prev = previousNavRoute(readStack(), currentRoute)
  const prevPath = prev?.split('?')[0]
  if (prev && prevPath === path) {
    // Exact previous page: real back restores its URL (incl. query) and,
    // via popstate in ScrollRestoration, its scroll position.
    markScrollRestoreOnNextNav(path, prev.split('?')[1] ?? '')
    router.back()
    return
  }
  markScrollRestoreOnNextNav(path, query)
  router.replace(href)
}
