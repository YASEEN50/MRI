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
      <div className="grid grid-cols-3 sm:grid-cols-6 gap-2.5 sm:gap-3">
        {services.map(service => (
          <Link
            key={service.key}
            href={service.href}
            className="flex flex-col items-center justify-center gap-2.5 min-h-[104px] px-2 py-4 rounded-[1.5rem] bg-gradient-to-b from-medical/15 to-white/[0.03] border border-medical/25 hover:border-medical/50 transition-all duration-300 mpi-btn-ripple"
          >
            <span className="w-12 h-12 rounded-2xl bg-medical/20 border border-medical/35 flex items-center justify-center text-medical-light">
              <HomeIcon name={service.icon} className="w-5 h-5" />
            </span>
            <span className="text-xs sm:text-sm font-bold text-white text-center leading-tight">
              {service.label}
            </span>
          </Link>
        ))}
      </div>
    </div>
  )
}
