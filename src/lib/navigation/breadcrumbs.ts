import { Role } from '@prisma/client'
import { getChatPath } from '@/lib/chat/paths'
import { prescriptionReturnHref } from '@/lib/navigation/prescription-paths'

export interface NavCrumb {
  label: string
  href?: string
}

const HIDDEN_PATHS = new Set([
  '/',
  '/login',
  '/register',
  '/forgot-password',
  '/reset-password',
  '/verify-email',
  '/select-role',
])

const SEGMENT_LABELS: Record<string, { ar: string; en: string }> = {
  dashboard: { ar: 'لوحة التحكم', en: 'Dashboard' },
  admin: { ar: 'الإدارة', en: 'Admin' },
  owner: { ar: 'لوحة المالك', en: 'Owner' },
  pending: { ar: 'الطلبات المعلقة', en: 'Pending requests' },
  verification: { ar: 'التحقق', en: 'Verification' },
  'verification-v2': { ar: 'التحقق المتقدم (v2)', en: 'Verification v2' },
  doctors: { ar: 'الأطباء', en: 'Doctors' },
  facilities: { ar: 'المنشآت', en: 'Facilities' },
  verify: { ar: 'مراجعة الطلب', en: 'Review request' },
  publications: { ar: 'المنشورات', en: 'Publications' },
  profile: { ar: 'الملف الشخصي', en: 'Profile' },
  appointments: { ar: 'المواعيد', en: 'Appointments' },
  'consult-now': { ar: 'استشارة فورية', en: 'Instant consult' },
  onboarding: { ar: 'إعداد الحساب', en: 'Onboarding' },
  doctor: { ar: 'الطبيب', en: 'Doctor' },
  client: { ar: 'العميل', en: 'Client' },
  facility: { ar: 'المنشأة', en: 'Facility' },
  schedule: { ar: 'الجدول', en: 'Schedule' },
  prescription: { ar: 'إدارة الوصفة', en: 'Manage prescription' },
  chat: { ar: 'المحادثات', en: 'Chat' },
  settings: { ar: 'الإعدادات', en: 'Settings' },
  analytics: { ar: 'التحليلات', en: 'Analytics' },
  availability: { ar: 'التوفر', en: 'Availability' },
  referrals: { ar: 'الإحالات', en: 'Referrals' },
  premio: { ar: 'بريميو', en: 'Premio' },
  'instant-consult': { ar: 'استشارة فورية', en: 'Instant consult' },
  'payment-settings': { ar: 'إعدادات الدفع', en: 'Payment settings' },
  'medical-records': { ar: 'السجل الطبي', en: 'Medical records' },
  overview: { ar: 'نظرة عامة', en: 'Overview' },
  departments: { ar: 'الأقسام', en: 'Departments' },
  'department-doctors': { ar: 'أطباء الأقسام', en: 'Department doctors' },
  'on-call': { ar: 'المناوبات', en: 'On-call' },
  moderation: { ar: 'الإشراف', en: 'Moderation' },
  finance: { ar: 'المركز المالي', en: 'Finance' },
  'audit-logs': { ar: 'سجل التدقيق', en: 'Audit logs' },
  withdrawals: { ar: 'سحوبات الأطباء', en: 'Withdrawals' },
  'patient-refunds': { ar: 'استردادات المرضى', en: 'Patient refunds' },
  'account-actions': { ar: 'إدارة الحسابات', en: 'Account actions' },
  'risk-config': { ar: 'إعداد المخاطر', en: 'Risk config' },
  'assign-admin': { ar: 'تعيين مشرف', en: 'Assign admin' },
  users: { ar: 'الأعضاء والمرضى', en: 'Members & Patients' },
  'give-premio': { ar: 'منح بريميو', en: 'Give premio' },
  'premio-settings': { ar: 'إعدادات بريميو', en: 'Premio settings' },
  stats: { ar: 'الإحصائيات', en: 'Statistics' },
  intelligence: { ar: 'الذكاء', en: 'Intelligence' },
  'fraud-events': { ar: 'احتيال', en: 'Fraud events' },
  security: { ar: 'الأمان', en: 'Security' },

  reviews: { ar: 'التقييمات', en: 'Reviews' },
  video: { ar: 'مكالمة فيديو', en: 'Video call' },
  rating: { ar: 'التقييم', en: 'Rating' },
  contact: { ar: 'تواصل', en: 'Contact' },
  about: { ar: 'من نحن', en: 'About' },
  privacy: { ar: 'الخصوصية', en: 'Privacy' },
  terms: { ar: 'الشروط', en: 'Terms' },
  signup: { ar: 'تسجيل', en: 'Signup' },
  'doctors-map': { ar: 'خريطة الأطباء', en: 'Doctors map' },
  ads: { ar: 'الإعلانات', en: 'Ads' },
  tasks: { ar: 'مهامي', en: 'My tasks' },
  advertise: { ar: 'إعلان مدفوع', en: 'Advertise' },
  support: { ar: 'الدعم', en: 'Support' },
  notifications: { ar: 'الإشعارات', en: 'Notifications' },
  unauthorized: { ar: 'غير مصرح', en: 'Unauthorized' },
  case: { ar: 'مسار الحالة الموحّد', en: 'Unified case path' },
  following: { ar: 'أطبائي ومنشآتي', en: 'Following' },
  labs: { ar: 'المختبرات الشريكة', en: 'Partner labs' },
  transactions: { ar: 'المعاملات', en: 'Transactions' },
  'suspicious-documents': { ar: 'مستندات مشبوهة', en: 'Suspicious documents' },
  'verification-stats': { ar: 'إحصائيات التحقق', en: 'Verification stats' },
  admins: { ar: 'المشرفون', en: 'Admins' },
  'forgot-password': { ar: 'نسيت كلمة المرور', en: 'Forgot password' },
  'reset-password': { ar: 'إعادة تعيين كلمة المرور', en: 'Reset password' },
  'verify-email': { ar: 'تأكيد البريد', en: 'Verify email' },
  'select-role': { ar: 'اختر نوع الحساب', en: 'Select role' },
  login: { ar: 'تسجيل الدخول', en: 'Login' },
  register: { ar: 'إنشاء حساب', en: 'Register' },
}

function isDynamicSegment(segment: string): boolean {
  return /^[0-9a-f-]{8,}$/i.test(segment) || /^\d+$/.test(segment)
}

function segmentLabel(segment: string, locale: string): string {
  const key = locale === 'ar' ? 'ar' : 'en'
  if (isDynamicSegment(segment)) {
    return key === 'ar' ? 'تفاصيل' : 'Details'
  }
  return SEGMENT_LABELS[segment]?.[key] ?? segment.replace(/-/g, ' ')
}

export function getDashboardHref(role?: string): string {
  switch (role) {
    case Role.OWNER:
      return '/owner'
    case Role.ADMIN:
      return '/dashboard/admin/verification'
    case Role.DOCTOR:
      return '/dashboard/doctor/schedule'
    case Role.FACILITY:
      return '/dashboard/facility/overview'
    case Role.CLIENT:
      return '/'
    default:
      return '/'
  }
}

const DASHBOARD_ROLE_DEFAULT: Record<string, string> = {
  client: '/dashboard/client/appointments',
  doctor: '/dashboard/doctor/schedule',
  facility: '/dashboard/facility/overview',
  admin: '/dashboard/admin/verification',
}

/** Map dashboard folder paths that have no index page to a real route. */
export function normalizeNavHref(path: string, role?: string): string {
  if (path === '/dashboard') return getDashboardHref(role)

  const roleRoot = path.match(/^\/dashboard\/(client|doctor|facility|admin)$/)
  if (roleRoot) {
    return DASHBOARD_ROLE_DEFAULT[roleRoot[1]] ?? getDashboardHref(role)
  }

  return path
}

export function getDashboardLabel(locale: string, role?: string): string {
  if (role === Role.OWNER) return locale === 'ar' ? 'لوحة المالك' : 'Owner dashboard'
  if (role && role !== Role.CLIENT) {
    return locale === 'ar' ? 'لوحة التحكم' : 'Dashboard'
  }
  return locale === 'ar' ? 'الرئيسية' : 'Home'
}

export interface NavOptions {
  roomId?: string | null
  /** Allow-listed origin enum for the prescription route (?from=). */
  from?: string | null
}

type BackRuleTarget =
  | string
  | ((pathname: string, role?: string, options?: NavOptions) => string)

const DASHBOARD_ROLE_HUB = /^\/dashboard\/(client|doctor|facility|admin)$/
const ROLE_DEFAULT_PAGES = new Set(Object.values(DASHBOARD_ROLE_DEFAULT))

/** Resolve a safe back target — avoids dashboard redirect loops for every role. */
export function collapseBackHref(current: string, candidate: string, role?: string): string {
  if (!candidate || candidate === current) return '/'

  if (candidate === '/dashboard' || DASHBOARD_ROLE_HUB.test(candidate)) {
    const roleKey = candidate.split('/')[2]
    const defaultPage = roleKey ? DASHBOARD_ROLE_DEFAULT[roleKey] : undefined
    if (defaultPage && defaultPage !== current) return defaultPage
    return '/'
  }

  if (ROLE_DEFAULT_PAGES.has(current)) return '/'

  const normalized = normalizeNavHref(candidate, role)
  if (normalized !== current) return normalized

  return '/'
}

/** Parent path for the prominent back button (may skip intermediate UUID segments). */
export function resolveBackHref(
  pathname: string,
  role?: string,
  options?: NavOptions,
): string | null {
  if (HIDDEN_PATHS.has(pathname)) return null

  const rules: Array<[RegExp, BackRuleTarget]> = [
    [/^\/admin\/doctors\/[^/]+\/verify$/, '/dashboard/admin/pending'],
    [/^\/admin\/facilities\/[^/]+\/verify$/, '/dashboard/admin/pending'],
    [/^\/admin\/verification-v2\/[^/]+$/, '/admin/verification-v2'],
    [/^\/admin\/verification-v2$/, '/dashboard/admin/pending'],
    [/^\/admin\/publications$/, '/admin'],
    [/^\/admin\/verification\/[^/]+$/, '/admin/verification'],
    [/^\/owner\/admins\/[^/]+$/, '/owner'],
    [/^\/dashboard\/support\/[^/]+$/, '/dashboard/support'],
    [/^\/dashboard\/support$/, '/'],
    [/^\/dashboard\/client\/chat$/, '/dashboard/client/appointments'],
    [/^\/dashboard\/doctor\/chat$/, '/dashboard/doctor/schedule'],
    [
      /^\/dashboard\/doctor\/prescription\/([^/]+)$/,
      (p, _r, opts) => prescriptionReturnHref(p.split('/')[4], opts?.from),
    ],
    [
      /^\/dashboard\/case\/([^/]+)$/,
      (p, r) => {
        const id = p.split('/')[3]
        if (r === Role.DOCTOR) return `/dashboard/doctor/schedule?appointmentId=${id}`
        if (r === Role.FACILITY) return '/dashboard/facility/appointments'
        if (r === Role.OWNER) return '/owner'
        if (r === Role.ADMIN) return '/admin'
        return '/dashboard/client/appointments'
      },
    ],
    [/^\/onboarding\/(client|doctor|facility)$/, '/select-role'],
    [/^\/doctor\/(pending|verify)$/, '/'],
    [/^\/facility\/(pending|verify)$/, '/'],
    [
      /^\/consult-now\/[^/]+\/video$/,
      (_p, r, opts) => getChatPath(r ?? Role.CLIENT, opts?.roomId),
    ],
    [/^\/doctors\/([^/]+)\/reviews$/, (p) => `/doctors/${p.split('/')[2]}`],
    [/^\/facilities\/[^/]+$/, '/facilities'],
    [/^\/doctors\/[^/]+$/, '/doctors'],
    [/^\/publications\/[^/]+$/, '/publications'],
    [/^\/appointments\/[^/]+\/(video|rating)$/, '/appointments'],
    [/^\/consult-now\/[^/]+\/rating$/, '/consult-now'],
  ]

  for (const [pattern, target] of rules) {
    if (pattern.test(pathname)) {
      const href =
        typeof target === 'function' ? target(pathname, role, options) : target
      // Prescription return targets are exact (incl. the doctor hub and the
      // anchored schedule query); collapsing them would lose the origin.
      if (pathname.startsWith('/dashboard/doctor/prescription/')) return href
      return collapseBackHref(pathname, href, role)
    }
  }

  const segments = pathname.split('/').filter(Boolean)
  if (segments.length <= 1) {
    const href = segments.length === 1 ? '/' : null
    return href ? collapseBackHref(pathname, href, role) : null
  }

  segments.pop()
  return collapseBackHref(pathname, `/${segments.join('/')}`, role)
}

function prependRootCrumb(
  pathname: string,
  crumbs: NavCrumb[],
  locale: string,
  _role?: string,
): NavCrumb[] {
  const rootHref = '/'
  const rootLabel = getDashboardLabel(locale)

  if (crumbs[0]?.href === rootHref) return crumbs
  return [{ label: rootLabel, href: rootHref }, ...crumbs]
}

export function buildNavigationTrail(
  pathname: string,
  locale: string,
  role?: string,
  options?: NavOptions,
): { backHref: string | null; backLabel: string | null; crumbs: NavCrumb[] } | null {
  if (HIDDEN_PATHS.has(pathname)) return null

  const segments = pathname.split('/').filter(Boolean)
  if (segments.length === 0) return null

  const crumbs: NavCrumb[] = []
  let path = ''

  // Intermediate paths with no index page: linking them lands on 404.
  const NON_INDEX_PATHS = new Set(['/dashboard/case', '/dashboard/doctor/prescription'])

  for (let i = 0; i < segments.length; i++) {
    path += `/${segments[i]}`
    const isLast = i === segments.length - 1
    const linkable = !isLast && !isDynamicSegment(segments[i]) && !NON_INDEX_PATHS.has(path)
    crumbs.push({
      label: segmentLabel(segments[i], locale),
      href: linkable ? normalizeNavHref(path, role) : undefined,
    })
  }

  const trail = prependRootCrumb(pathname, crumbs, locale, role)
  const backHref = resolveBackHref(pathname, role, options)

  let backLabel: string | null = null
  if (backHref) {
    const match = trail.find((c) => c.href === backHref)
    backLabel = match?.label ?? (locale === 'ar' ? 'رجوع' : 'Back')
  }

  return { backHref, backLabel, crumbs: trail }
}
