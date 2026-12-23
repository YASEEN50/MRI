'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useTranslations } from 'next-intl'

/**
 * If a stale/bookmarked instant-consult path lands on 404 (seen in Pi
 * Browser after a video call), offer the real instant page instead of
 * only sending the user home.
 */
export default function NotFoundInstantRecovery() {
  const pathname = usePathname() ?? ''
  const t = useTranslations('nav')

  const isDoctorInstant = pathname.startsWith('/dashboard/doctor/instant')
  const isPatientInstant =
    pathname.startsWith('/consult') || pathname.startsWith('/instant')
  if (!isDoctorInstant && !isPatientInstant) return null

  const href = isDoctorInstant
    ? '/dashboard/doctor/instant-consult'
    : '/consult-now'
  if (pathname === href) return null

  return (
    <Link
      href={href}
      prefetch={false}
      className="inline-block px-6 py-3 mb-3 me-2 bg-white/10 hover:bg-white/15 border border-white/15 text-white rounded-xl text-sm font-semibold transition-all"
    >
      ⚡ {t('instant_consult')}
    </Link>
  )
}
