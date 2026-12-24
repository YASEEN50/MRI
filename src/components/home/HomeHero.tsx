import { getTranslations } from 'next-intl/server'
import HomeHeroSearch from '@/components/home/HomeHeroSearch'
import HomeHeroActions from '@/components/home/HomeHeroActions'
import { Role } from '@prisma/client'
import HomeIcon, { type HomeIconName } from '@/components/home/HomeIcon'
import { LanguageDropdown } from '@/components/i18n/LanguageDropdown'

interface HomeHeroProps {
  locale: string
  role: Role
}

const TRUST_CHIPS: ReadonlyArray<{ key: 'verified' | 'secure' | 'fast'; icon: HomeIconName }> = [
  { key: 'verified', icon: 'shield' },
  { key: 'secure', icon: 'lock' },
  { key: 'fast', icon: 'bolt' },
]

export default async function HomeHero({ locale, role }: HomeHeroProps) {
  const t = await getTranslations('home')
  const tw = await getTranslations('widgetsExtra')

  return (
    <section className="relative overflow-hidden mpi-grid-bg mpi-hero-glow">
      <div className="absolute top-0 left-1/2 -translate-x-1/2 w-[800px] h-[360px] bg-primary/10 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute bottom-0 end-0 w-[320px] h-[240px] bg-accent/5 rounded-full blur-3xl pointer-events-none" />

      <div className="relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-5 pb-6 sm:pt-10 sm:pb-10 text-center animate-fade-in">
        <div className="mpi-hero-panel px-4 py-7 sm:px-10 sm:py-10">
        <div className="inline-flex items-center gap-2 px-4 py-2 bg-medical/15 border border-medical/40 rounded-full text-medical-light text-sm font-bold mb-5">
          <span className="w-2 h-2 rounded-full bg-medical animate-pulse-soft" />
          {tw('heroBadge')}
        </div>

        <div className="flex justify-center mb-5">
          <LanguageDropdown variant="prominent" />
        </div>

        <div className="flex items-center justify-center gap-3 mb-3 sm:mb-4">
          <div
            className="hidden sm:flex w-12 h-12 rounded-2xl bg-gradient-to-br from-primary/30 to-accent/20 border border-primary/25 items-center justify-center shrink-0"
            aria-hidden
          >
            <svg className="w-6 h-6 text-accent" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.75}
                d="M4.318 6.318a4.5 4.5 0 000 6.364L12 20.364l7.682-7.682a4.5 4.5 0 00-6.364-6.364L12 7.636l-1.318-1.318a4.5 4.5 0 00-6.364 0z" />
            </svg>
          </div>
          <h1 className="text-3xl sm:text-5xl lg:text-6xl font-extrabold text-white leading-tight tracking-tight">
            {t('hero_title')}
          </h1>
        </div>

        <p className="text-sm sm:text-base text-slate-400 max-w-2xl mx-auto mb-4 sm:mb-5 leading-relaxed">
          {t('hero_subtitle')}
        </p>

        <div className="grid grid-cols-3 gap-2 sm:flex sm:flex-wrap items-stretch justify-center mb-6 max-w-2xl mx-auto">
          {TRUST_CHIPS.map(chip => (
            <span
              key={chip.key}
              className="inline-flex flex-col sm:flex-row items-center justify-center gap-1.5 px-2 sm:px-4 py-3 rounded-2xl text-xs sm:text-sm font-bold bg-medical/10 border border-medical/30 text-medical-mint"
            >
              <HomeIcon name={chip.icon} className="w-3.5 h-3.5 text-accent" />
              {t(`trust_${chip.key}` as 'home.trust_verified')}
            </span>
          ))}
        </div>

        <div className="mb-4 sm:mb-6 px-1 sm:px-4 max-w-2xl mx-auto">
          <HomeHeroSearch />
        </div>

        <HomeHeroActions locale={locale} role={role} isLoggedIn />
        </div>
      </div>
    </section>
  )
}
