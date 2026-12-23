/**
 * Dashboard subtrees the OWNER may open directly. Everything else under
 * /dashboard bounces the owner back to /owner in middleware — which is why
 * the support-tickets card (linking to /dashboard/support) never opened:
 * support was missing from this list even though the support APIs already
 * treat OWNER as staff.
 *
 * Matching is segment-exact so lookalikes such as /dashboard/supportXYZ
 * are not accidentally allowed.
 */
const OWNER_DASHBOARD_PREFIXES = [
  '/dashboard/admin',
  '/dashboard/client',
  '/dashboard/case',
  '/dashboard/support',
] as const

export function isOwnerAllowedDashboardPath(pathname: string): boolean {
  return OWNER_DASHBOARD_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  )
}
