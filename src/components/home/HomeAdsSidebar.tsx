import Link from 'next/link'
import { getTranslations } from 'next-intl/server'
import { getLocaleMeta } from '@/i18n/locales'
import HomeIcon from '@/components/home/HomeIcon'
import DismissibleSidebarAds from '@/components/ads/DismissibleSidebarAds'
import type { HomeSidebarAd } from '@/lib/home/get-home-ads'

interface HomeAdsSidebarProps {
  ads: HomeSidebarAd[]
  locale: string
  variant?: 'sidebar' | 'section'
}

export default async function HomeAdsSidebar({ ads, locale, variant = 'sidebar' }: HomeAdsSidebarProps) {
  const t = await getTranslations('widgetsExtra')
  const { dir } = getLocaleMeta(locale)
  const arrow = dir === 'rtl' ? '←' : '→'
  const isSection = variant === 'section'

  return (
    <aside className={isSection ? 'space-y-4' : 'space-y-4 lg:sticky lg:top-24'}>
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-lg sm:text-xl font-bold text-white">{t('sponsoredAdsTitle')}</h2>
        <span className="text-[10px] uppercase tracking-wide text-amber-300 bg-amber-500/10 border border-amber-500/25 px-2.5 py-1 rounded-full shrink-0">
          {t('sponsoredTag')}
        </span>
      </div>

      {ads.length === 0 ? (
        <div className="mpi-card p-6 text-center border border-amber-500/15 bg-gradient-to-br from-amber-500/5 to-transparent">
          <div className="w-12 h-12 mx-auto mb-3 rounded-2xl bg-amber-500/15 border border-amber-500/25 flex items-center justify-center text-amber-300">
            <HomeIcon name="megaphone" className="w-6 h-6" />
          </div>
          <p className="text-slate-400 text-sm mb-4 max-w-md mx-auto leading-relaxed">
            {t('adSpaceAvailable')}
          </p>
          <Link
            href="/advertise"
            className="inline-flex px-5 py-2.5 rounded-2xl text-sm font-semibold bg-gradient-to-r from-amber-500/20 to-amber-600/10 border border-amber-500/30 text-amber-300 hover:bg-amber-500/25 transition-all active:scale-[0.98]"
          >
            {t('advertiseWithUs')}
          </Link>
        </div>
      ) : (
        <DismissibleSidebarAds
          ads={ads}
          variant={variant}
          sponsoredLabel={t('sponsoredTag')}
          closeLabel={t('adCloseLabel')}
        />
      )}

      <Link
        href="/advertise"
        className="block w-full text-center px-4 py-3 rounded-2xl text-sm font-medium bg-white/5 border border-white/10 text-slate-300 hover:bg-white/10 hover:text-white transition-all"
      >
        {arrow} {t('requestPaidAd')}
      </Link>
    </aside>
  )
}
