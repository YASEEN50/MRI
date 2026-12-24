// src/app/page.tsx — Authenticated home (guests see pi.html via middleware)
export const dynamic = 'force-dynamic'

import { Suspense } from 'react'
import { getTranslations } from 'next-intl/server'
import { getLocale } from 'next-intl/server'
import Navbar from '@/components/common/Navbar'
import Footer from '@/components/common/Footer'
import HomeHero from '@/components/home/HomeHero'
import HomeSection from '@/components/home/HomeSection'
import HomeServicesStrip from '@/components/home/HomeServicesStrip'
import HomeStatsGrid from '@/components/home/HomeStatsGrid'
import HomeSpecialtiesStrip from '@/components/home/HomeSpecialtiesStrip'
import HomeFeaturedDoctors from '@/components/home/HomeFeaturedDoctors'
import HomeFeaturedFacilities from '@/components/home/HomeFeaturedFacilities'
import HomePublicationsSection from '@/components/home/HomePublicationsSection'
import HomeAdsSection from '@/components/home/HomeAdsSection'
import HomeAdsSidebar from '@/components/home/HomeAdsSidebar'
import TopAdBanner from '@/components/ads/TopAdBanner'
import ExploreFeedAdBanner from '@/components/ads/ExploreFeedAdBanner'
import {
  getActiveExploreFeedAds,
  getActiveHomeSidebarAds,
  getActiveTopBannerAds,
} from '@/lib/home/get-home-ads'
import { getAdSettings } from '@/lib/ads/settings'
import HomeConsultBanner from '@/components/home/HomeConsultBanner'
import HomeExploreTabs from '@/components/home/HomeExploreTabs'
import type { HomeIconName } from '@/components/home/HomeIcon'
import {
  HomeAdsSkeleton,
  HomeCardRowSkeleton,
  HomePublicationsSkeleton,
  HomeSpecialtiesSkeleton,
} from '@/components/home/HomeSkeletons'
import HomeReveal from '@/components/home/HomeReveal'
import { prisma } from '@/lib/prisma'
import { ApprovalStatus, Role } from '@prisma/client'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { redirect } from 'next/navigation'
import { doctorProfilePublicWhere, expireStalePremios } from '@/lib/premio/active-premio'

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((_, reject) =>
      setTimeout(() => reject(new Error('DB_TIMEOUT')), ms),
    ),
  ])
}

async function getStats() {
  await expireStalePremios()
  const [doctors, facilities, appointments] = await Promise.all([
    prisma.doctorProfile.count({ where: doctorProfilePublicWhere() }),
    prisma.facilityProfile.count({ where: { approvalStatus: ApprovalStatus.APPROVED } }),
    prisma.appointment.count({ where: { deletedAt: null } }),
  ])
  return { doctors, facilities, appointments }
}

export default async function HomePage() {
  const t = await getTranslations()
  const locale = await getLocale() as 'ar' | 'en'
  const session = await getServerSession(authOptions)

  if (!session?.user) {
    redirect('/login')
  }

  const role = session.user.role as Role

  let stats = { doctors: 0, facilities: 0, appointments: 0 }
  try {
    stats = await withTimeout(getStats(), 4000)
  } catch (e) {
    console.error('[HomePage] stats error:', e)
  }

  const [topBannerAds, exploreFeedAds, sidebarAds, adSettings] = await Promise.all([
    withTimeout(getActiveTopBannerAds(5), 2500).catch(() => []),
    withTimeout(getActiveExploreFeedAds(2), 2500).catch(() => []),
    withTimeout(getActiveHomeSidebarAds(3), 2500).catch(() => []),
    withTimeout(getAdSettings(), 2500).catch(() => null),
  ])

  const statItems: Array<{ value: number; label: string; icon: HomeIconName }> = [
    { value: stats.doctors, label: t('home.stats_doctors'), icon: 'stethoscope' },
    { value: stats.facilities, label: t('home.stats_facilities'), icon: 'hospital' },
    { value: stats.appointments, label: t('home.stats_appointments'), icon: 'calendar' },
  ]

  return (
    <div className="min-h-screen bg-background flex flex-col mpi-patient-light">
      <Navbar locale={locale} />
      {topBannerAds.length > 0 && (
        <TopAdBanner
          ads={topBannerAds}
          rotationSec={adSettings?.topBannerRotationSec ?? 7}
        />
      )}
      <HomeHero locale={locale} role={role} />

      <HomeReveal>
        <HomeSection className="pt-5 pb-2 sm:pt-8">
          <HomeConsultBanner role={role} />
        </HomeSection>
      </HomeReveal>

      <HomeReveal>
        <HomeSection bordered className="py-6 sm:py-8">
          <HomeServicesStrip role={role} />
        </HomeSection>
      </HomeReveal>

      <HomeReveal>
        <HomeSection bordered id="specialties" className="py-6 sm:py-8 scroll-mt-20">
          <Suspense fallback={<HomeSpecialtiesSkeleton />}>
            <HomeSpecialtiesStrip />
          </Suspense>
        </HomeSection>
      </HomeReveal>

      <HomeReveal>
        <HomeSection bordered id="explore" className="py-8 sm:py-10 scroll-mt-20">
          {exploreFeedAds.length > 0 && (
            <ExploreFeedAdBanner ads={exploreFeedAds} />
          )}
          <div className={sidebarAds.length > 0 ? 'grid grid-cols-1 lg:grid-cols-12 gap-8 items-start' : ''}>
            <div className={sidebarAds.length > 0 ? 'lg:col-span-8 min-w-0' : ''}>
              <HomeExploreTabs
                doctorsNode={
                  <div id="featured-doctors">
                    <Suspense fallback={<HomeCardRowSkeleton count={3} />}>
                      <HomeFeaturedDoctors />
                    </Suspense>
                  </div>
                }
                facilitiesNode={
                  <div id="featured-facilities">
                    <Suspense fallback={<HomeCardRowSkeleton count={4} />}>
                      <HomeFeaturedFacilities />
                    </Suspense>
                  </div>
                }
                publicationsNode={
                  <div id="publications">
                    <Suspense fallback={<HomePublicationsSkeleton />}>
                      <HomePublicationsSection />
                    </Suspense>
                  </div>
                }
              />
            </div>
            {sidebarAds.length > 0 && (
              <div id="ads" className="lg:col-span-4 min-w-0">
                <HomeAdsSidebar ads={sidebarAds} locale={locale} variant="sidebar" />
              </div>
            )}
          </div>
        </HomeSection>
      </HomeReveal>

      {sidebarAds.length === 0 && (
        <HomeReveal>
          <HomeSection bordered id="ads" className="py-6 sm:py-8">
            <Suspense fallback={<HomeAdsSkeleton />}>
              <HomeAdsSection variant="section" limit={3} />
            </Suspense>
          </HomeSection>
        </HomeReveal>
      )}

      <HomeReveal>
        <HomeSection bordered className="py-8 pb-12">
          <HomeStatsGrid stats={statItems} />
        </HomeSection>
      </HomeReveal>

      <Footer locale={locale} />
    </div>
  )
}
