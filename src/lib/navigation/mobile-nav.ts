export type MobileNavIcon =
  | 'home'
  | 'doctors'
  | 'consult'
  | 'calendar'
  | 'chat'
  | 'grid'
  | 'queue'
  | 'tasks'
  | 'users'
  | 'wallet'
  | 'bell'

export type MobileNavLabelKey =
  | 'home'
  | 'doctors'
  | 'consult'
  | 'appointments'
  | 'schedule'
  | 'instant'
  | 'messages'
  | 'overview'
  | 'staff'
  | 'queue'
  | 'adminPanel'
  | 'tasks'
  | 'ownerPanel'
  | 'users'
  | 'finance'
  | 'notifications'

export interface MobileNavItem {
  key: string
  href: string
  labelKey: MobileNavLabelKey
  icon: MobileNavIcon
  highlight?: boolean
  badge?: 'notifications'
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

export function buildMobileNavItems(role?: string | null): MobileNavItem[] {
  switch (role) {
    case 'DOCTOR':
      return [
        { key: 'home', href: '/', labelKey: 'home', icon: 'home' },
        { key: 'schedule', href: '/dashboard/doctor/schedule', labelKey: 'schedule', icon: 'calendar' },
        { key: 'instant', href: '/dashboard/doctor/instant-consult', labelKey: 'instant', icon: 'consult', highlight: true },
        { key: 'messages', href: '/dashboard/doctor/chat', labelKey: 'messages', icon: 'chat' },
        { key: 'notifications', href: '/notifications', labelKey: 'notifications', icon: 'bell', badge: 'notifications' },
      ]
    case 'FACILITY':
      return [
        { key: 'home', href: '/', labelKey: 'home', icon: 'home' },
        { key: 'appointments', href: '/dashboard/facility/appointments', labelKey: 'appointments', icon: 'calendar' },
        { key: 'overview', href: '/dashboard/facility/overview', labelKey: 'overview', icon: 'grid', highlight: true },
        { key: 'staff', href: '/dashboard/facility/department-doctors', labelKey: 'staff', icon: 'doctors' },
        { key: 'notifications', href: '/notifications', labelKey: 'notifications', icon: 'bell', badge: 'notifications' },
      ]
    case 'ADMIN':
      return [
        { key: 'home', href: '/', labelKey: 'home', icon: 'home' },
        { key: 'queue', href: '/dashboard/admin/pending', labelKey: 'queue', icon: 'queue' },
        { key: 'admin', href: '/admin', labelKey: 'adminPanel', icon: 'grid', highlight: true },
        { key: 'tasks', href: '/admin/tasks', labelKey: 'tasks', icon: 'tasks' },
        { key: 'notifications', href: '/notifications', labelKey: 'notifications', icon: 'bell', badge: 'notifications' },
      ]
    case 'OWNER':
      return [
        { key: 'home', href: '/', labelKey: 'home', icon: 'home' },
        { key: 'users', href: '/owner/users', labelKey: 'users', icon: 'users' },
        { key: 'owner', href: '/owner', labelKey: 'ownerPanel', icon: 'grid', highlight: true },
        { key: 'finance', href: '/owner/finance', labelKey: 'finance', icon: 'wallet' },
        { key: 'notifications', href: '/notifications', labelKey: 'notifications', icon: 'bell', badge: 'notifications' },
      ]
    default:
      return [
        { key: 'home', href: '/', labelKey: 'home', icon: 'home' },
        { key: 'doctors', href: '/doctors', labelKey: 'doctors', icon: 'doctors' },
        { key: 'consult', href: '/consult-now', labelKey: 'consult', icon: 'consult', highlight: true },
        { key: 'appointments', href: '/dashboard/client/appointments', labelKey: 'appointments', icon: 'calendar' },
        { key: 'notifications', href: '/notifications', labelKey: 'notifications', icon: 'bell', badge: 'notifications' },
      ]
  }
}

export function isMobileNavItemActive(pathname: string | null, href: string): boolean {
  if (!pathname) return false
  if (href === '/') return pathname === '/'
  return pathname === href || pathname.startsWith(`${href}/`)
}
