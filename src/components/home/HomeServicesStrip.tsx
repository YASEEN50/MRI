import Link from 'next/link'
import { getTranslations } from 'next-intl/server'
import { Role } from '@prisma/client'
import HomeIcon, { type HomeIconName } from '@/components/home/HomeIcon'

interface HomeServicesStripProps {
  role?: Role
}

function appointmentsHref(role?: Role): string {
  switch (role) {
    case Role.DOCTOR:
      return '/dashboard/doctor/schedule'
    case Role.FACILITY:
      return '/dashboard/facility/appointments'
    case Role.ADMIN:
      return '/dashboard/admin/verification'
    case Role.OWNER:
      return '/owner'
    default:
      return '/dashboard/client/appointments'
  }
}

export default async function HomeServicesStrip({ role }: HomeServicesStripProps) {
  const t = await getTranslations('home')

  const services: Array<{ key: string; href: string; icon: HomeIconName; label: string }> = [
    { key: 'doctors', href: '/doctors', icon: 'stethoscope', label: t('services_doctors') },
    { key: 'facilities', href: '/facilities', icon: 'hospital', label: t('services_facilities') },
    { key: 'labs', href: '/facilities?type=LABORATORY', icon: 'flask', label: t('services_labs') },
    { key: 'pharmacies', href: '/facilities?type=PHARMACY', icon: 'pill', label: t('services_pharmacies') },
    { key: 'appointments', href: appointmentsHref(role), icon: 'calendar', label: t('services_appointments') },
    ...(role !== Role.DOCTOR
      ? [{ key: 'consult', href: '/consult-now', icon: 'bolt' as HomeIconName, label: t('services_consult') }]
      : []),
  ]

  return (
    <div>
      <h2 className="text-lg font-bold text-white mb-4 flex items-center gap-2.5">
        <span className="w-7 h-7 rounded-lg bg-primary/15 border border-primary/25 flex items-center justify-center text-accent shrink-0">
          <HomeIcon name="star" className="w-4 h-4" />
        </span>
        {t('services_title')}
      </h2>
      <div className="flex gap-3 overflow-x-auto pb-2 snap-x snap-mandatory -mx-1 px-1 [scrollbar-width:thin]">
        {services.map(service => (
          <Link
            key={service.key}
            href={service.href}
            className="snap-start shrink-0 flex flex-col items-center gap-2 min-w-[92px] min-h-[72px] px-4 py-3.5 rounded-2xl bg-white/[0.04] border border-white/[0.08] hover:border-primary/30 hover:bg-primary/10 transition-all duration-300 mpi-btn-ripple"
          >
            <span className="w-10 h-10 rounded-xl bg-primary/15 border border-primary/20 flex items-center justify-center text-accent">
              <HomeIcon name={service.icon} className="w-5 h-5" />
            </span>
            <span className="text-xs font-medium text-slate-300 text-center leading-tight whitespace-nowrap">
              {service.label}
            </span>
          </Link>
        ))}
      </div>
    </div>
  )
}
