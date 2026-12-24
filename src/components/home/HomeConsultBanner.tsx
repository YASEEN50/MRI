import Link from 'next/link'
import { getTranslations } from 'next-intl/server'
import { Role } from '@prisma/client'
import HomeIcon from '@/components/home/HomeIcon'

interface HomeConsultBannerProps {
  role: Role
}

export default async function HomeConsultBanner({ role }: HomeConsultBannerProps) {
  if (role === Role.DOCTOR || role === Role.FACILITY) return null

  const t = await getTranslations('home')

  return (
    <div className="mpi-hero-panel mpi-consult-panel relative overflow-hidden p-6 sm:p-9">
      <div className="absolute top-0 end-0 w-40 h-40 bg-accent/10 rounded-full blur-3xl pointer-events-none" />
      <div className="relative flex flex-col sm:flex-row sm:items-center gap-6">
        <div className="flex-1 text-center sm:text-start">
          <span className="mpi-trust-badge mb-3">
            <HomeIcon name="bolt" className="w-3.5 h-3.5" />
            {t('consult_banner_badge')}
          </span>
          <h2 className="text-2xl sm:text-3xl font-extrabold text-white mb-2">{t('consult_banner_title')}</h2>
          <p className="text-slate-400 text-sm leading-relaxed max-w-lg">{t('consult_banner_subtitle')}</p>
        </div>
        <div className="flex flex-col sm:flex-row gap-3 shrink-0 w-full sm:w-auto">
          <Link
            href="/consult-now"
            className="mpi-pi-btn px-7 py-4 min-h-[52px] text-base"
          >
            <HomeIcon name="bolt" className="w-4 h-4" />
            {t('services_consult')}
          </Link>
          <Link
            href="/doctors"
            className="mpi-btn-ripple inline-flex items-center justify-center gap-2 px-6 py-3.5 min-h-[48px] rounded-2xl bg-white/5 hover:bg-white/10 border border-white/10 text-slate-200 font-medium text-sm transition-all"
          >
            <HomeIcon name="search" className="w-4 h-4" />
            {t('hero_cta')}
          </Link>
        </div>
      </div>
    </div>
  )
}
