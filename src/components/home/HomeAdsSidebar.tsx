import Link from 'next/link'
import Image from 'next/image'
import { getTranslations } from 'next-intl/server'
import { getLocaleMeta } from '@/i18n/locales'
import HomeIcon from '@/components/home/HomeIcon'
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
        <h2 className="text-xl font-bold text-white">{t('sponsoredAdsTitle')}</h2>
        <span className="text-[10px] uppercase tracking-wide text-amber-400/90 bg-amber-500/10 border border-amber-500/25 px-2.5 py-1 rounded-full">
          {t('sponsoredTag')}
        </span>
      </div>

      {ads.length === 0 ? (
        <div className="mpi-card p-6 sm:p-8 text-center border border-amber-500/15 bg-gradient-to-br from-amber-500/5 to-transparent">
          <div className="w-14 h-14 mx-auto mb-3 rounded-2xl bg-amber-500/15 border border-amber-500/25 flex items-center justify-center text-amber-300">
            <HomeIcon name="megaphone" className="w-7 h-7" />
          </div>
          <p className="text-slate-400 text-sm mb-5 max-w-md mx-auto leading-relaxed">
            {t('adSpaceAvailable')}
          </p>
          <Link
            href="/advertise"
            className="inline-flex px-6 py-3 rounded-2xl text-sm font-semibold bg-gradient-to-r from-amber-500/20 to-amber-600/10 border border-amber-500/30 text-amber-300 hover:bg-amber-500/25 transition-all active:scale-[0.98]"
          >
            {t('advertiseWithUs')}
          </Link>
        </div>
      ) : (
        <div className={isSection ? 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4' : 'space-y-4'}>
          {ads.map(ad => (
            <a
              key={ad.id}
              href={`/api/ads/${ad.id}/click`}
              target="_blank"
              rel="noopener noreferrer sponsored"
              className="mpi-card block overflow-hidden hover:border-amber-500/30 transition-all duration-300 group"
            >
              {ad.imageUrl && (
                <div className="h-32 overflow-hidden relative">
                  <Image
                    src={ad.imageUrl}
                    alt={ad.title}
                    width={320}
                    height={128}
                    unoptimized
                    loading="lazy"
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                  />
                </div>
              )}
              <div className="p-4">
                <p className="text-[10px] text-amber-400/80 mb-1">{t('sponsoredTag')}</p>
                <h3 className="text-white font-semibold text-sm mb-1 line-clamp-2 group-hover:text-amber-300 transition-colors">
                  {ad.title}
                </h3>
                {ad.description && (
                  <p className="text-slate-400 text-xs line-clamp-2">{ad.description}</p>
                )}
                <p className="text-slate-500 text-xs mt-2 truncate">{ad.advertiserName}</p>
              </div>
            </a>
          ))}
        </div>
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
