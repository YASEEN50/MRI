import Link from 'next/link'
import { getTranslations } from 'next-intl/server'
import { Role } from '@prisma/client'
import HomeIcon, { type HomeIconName } from '@/components/home/HomeIcon'

interface HomeHeroActionsProps {
  locale: string
  role?: Role
  isLoggedIn: boolean
}

function dashboardCta(
  role: Role | undefined,
  tw: (key: string) => string,
): { href: string; label: string; icon: HomeIconName } | null {
  switch (role) {
    case Role.DOCTOR:
      return {
        href: '/dashboard/doctor/publications',
        label: tw('myPublications'),
        icon: 'file',
      }
    case Role.FACILITY:
      return {
        href: '/dashboard/facility/overview',
        label: tw('facilityDashboard'),
        icon: 'hospital',
      }
    case Role.ADMIN:
      return {
        href: '/dashboard/admin/verification',
        label: tw('adminDashboard'),
        icon: 'settings',
      }
    case Role.OWNER:
      return {
        href: '/owner',
        label: tw('ownerDashboard'),
        icon: 'crown',
      }
    case Role.CLIENT:
      return {
        href: '/dashboard/client/appointments',
        label: tw('myAppointments'),
        icon: 'calendar',
      }
    default:
      return null
  }
}

const secondaryBtn =
  'mpi-btn-ripple inline-flex items-center justify-center gap-2 px-6 py-3 bg-white/5 hover:bg-white/10 border border-white/10 hover:border-white/20 text-slate-200 font-medium rounded-2xl transition-all duration-300 text-sm'

export default async function HomeHeroActions({ role, isLoggedIn }: HomeHeroActionsProps) {
  const t = await getTranslations('home')
  const tw = await getTranslations('widgetsExtra')
  const dashboard = isLoggedIn ? dashboardCta(role, tw) : null
  const primaryHref = role === Role.DOCTOR ? '/dashboard/doctor/schedule' : '/doctors'
  const primaryLabel = role === Role.DOCTOR ? tw('mySchedule') : t('hero_cta')
  const primaryIcon: HomeIconName = role === Role.DOCTOR ? 'calendar' : 'search'

  return (
    <div className="flex flex-col sm:flex-row gap-3 justify-center flex-wrap">
      <Link
        href={primaryHref}
        className="inline-flex items-center justify-center gap-2 px-8 py-3.5 bg-gradient-to-r from-primary to-primary-600 hover:from-primary-400 hover:to-primary text-white font-semibold rounded-2xl transition-all duration-300 shadow-glow-primary text-sm mpi-btn-ripple"
      >
        <HomeIcon name={primaryIcon} className="w-4 h-4" />
        {primaryLabel}
      </Link>
      <Link href="/publications" className={secondaryBtn}>
        <HomeIcon name="file" className="w-4 h-4 text-accent" />
        {tw('doctorPublications')}
      </Link>
      {dashboard ? (
        <Link href={dashboard.href} className={secondaryBtn}>
          <HomeIcon name={dashboard.icon} className="w-4 h-4 text-accent" />
          {dashboard.label}
        </Link>
      ) : (
        <Link href="/register?site=full" className={secondaryBtn}>
          <HomeIcon name="plus" className="w-4 h-4 text-accent" />
          {t('hero_cta_secondary')}
        </Link>
      )}
    </div>
  )
}
