import { getLocale } from 'next-intl/server'
import HomeAdsSidebar from '@/components/home/HomeAdsSidebar'
import { getActiveHomeSidebarAds } from '@/lib/home/get-home-ads'

interface HomeAdsSectionProps {
  variant?: 'sidebar' | 'section'
  limit?: number
}

export default async function HomeAdsSection({
  variant = 'section',
  limit = 3,
}: HomeAdsSectionProps) {
  const locale = (await getLocale()) as 'ar' | 'en'

  let ads: Awaited<ReturnType<typeof getActiveHomeSidebarAds>> = []
  try {
    ads = await getActiveHomeSidebarAds(limit)
  } catch {
    ads = []
  }

  return <HomeAdsSidebar ads={ads} locale={locale} variant={variant} />
}
