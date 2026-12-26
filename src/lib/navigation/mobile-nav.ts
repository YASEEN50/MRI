export type MobileNavIcon =
  | 'home'
  | 'consult'
  | 'calendar'
  | 'grid'
  | 'queue'
  | 'wallet'
  | 'file'
  | 'user'

export type MobileNavLabelKey =
  | 'home'
  | 'appointments'
  | 'instant'
  | 'overview'
  | 'queue'
  | 'adminPanel'
  | 'ownerPanel'
  | 'finance'
  | 'medicalFile'
  | 'account'

export interface MobileNavItem {
  key: string
  href: string
  labelKey: MobileNavLabelKey
  icon: MobileNavIcon
}

const HIDDEN_EXACT = new Set([
  '/login',
  '/login/mfa',
  '/register',
  '/forgot-password',
  '/reset-password',
  '/verify-email',
  '/select-role',
  '/unauthorized',
])

const HIDDEN_PREFIXES = [
  '/onboarding',
  '/dashboard/client/chat',
  '/dashboard/doctor/chat',
]

export function shouldHideMobileBottomNav(pathname: string | null): boolean {
  if (!pathname) return true
  if (HIDDEN_EXACT.has(pathname)) return true
  if (HIDDEN_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`))) {
    return true
  }
  if (/^\/appointments\/[^/]+\/video$/.test(pathname)) return true
  if (/^\/consult-now\/[^/]+\/video$/.test(pathname)) return true
  return false
}

// Four-item bar approved 2026-12-24 (Design 1 mockup): home, the role's
// main work page, one more core page, account. Every href is an existing
// page; notifications stay in the top Navbar bell.
export function buildMobileNavItems(role?: string | null): MobileNavItem[] {
  switch (role) {
    case 'DOCTOR':
      return [
        { key: 'board', href: '/dashboard/doctor', labelKey: 'overview', icon: 'grid' },
        { key: 'schedule', href: '/dashboard/doctor/schedule', labelKey: 'appointments', icon: 'calendar' },
        { key: 'instant', href: '/dashboard/doctor/instant-consult', labelKey: 'instant', icon: 'consult' },
        { key: 'account', href: '/profile', labelKey: 'account', icon: 'user' },
      ]
    case 'FACILITY':
      return [
        { key: 'home', href: '/', labelKey: 'home', icon: 'home' },
        { key: 'appointments', href: '/dashboard/facility/appointments', labelKey: 'appointments', icon: 'calendar' },
        { key: 'overview', href: '/dashboard/facility/overview', labelKey: 'overview', icon: 'grid' },
        { key: 'account', href: '/profile', labelKey: 'account', icon: 'user' },
      ]
    case 'ADMIN':
      return [
        { key: 'home', href: '/', labelKey: 'home', icon: 'home' },
        { key: 'queue', href: '/dashboard/admin/pending', labelKey: 'queue', icon: 'queue' },
        { key: 'admin', href: '/admin', labelKey: 'adminPanel', icon: 'grid' },
        { key: 'account', href: '/profile', labelKey: 'account', icon: 'user' },
      ]
    case 'OWNER':
      return [
        { key: 'home', href: '/', labelKey: 'home', icon: 'home' },
        { key: 'owner', href: '/owner', labelKey: 'ownerPanel', icon: 'grid' },
        { key: 'finance', href: '/owner/finance', labelKey: 'finance', icon: 'wallet' },
        { key: 'account', href: '/profile', labelKey: 'account', icon: 'user' },
      ]
    default:
      return [
        { key: 'home', href: '/', labelKey: 'home', icon: 'home' },
        { key: 'appointments', href: '/dashboard/client/appointments', labelKey: 'appointments', icon: 'calendar' },
        { key: 'medicalFile', href: '/dashboard/client/medical-records', labelKey: 'medicalFile', icon: 'file' },
        { key: 'account', href: '/profile', labelKey: 'account', icon: 'user' },
      ]
  }
}

export function isMobileNavItemActive(pathname: string | null, href: string): boolean {
  if (!pathname) return false
  if (href === '/') return pathname === '/'
  return pathname === href || pathname.startsWith(`${href}/`)
}

// Longest matching href wins, so /owner/finance highlights Finance only,
// not the Owner panel item whose href is its prefix.
export function activeMobileNavKey(
  pathname: string | null,
  items: MobileNavItem[],
): string | null {
  let best: MobileNavItem | null = null
  for (const item of items) {
    if (!isMobileNavItemActive(pathname, item.href)) continue
    if (!best || item.href.length > best.href.length) best = item
  }
  return best?.key ?? null
}
