'use client'

import Link from 'next/link'
import Image from 'next/image'
import { useTranslations } from 'next-intl'
import Badge from '@/components/ui/Badge'
import HomeIcon from '@/components/home/HomeIcon'

interface HomeFacilityTileProps {
  id: string
  name: string
  type: string
  city: string
  averageRating: number
  totalReviews: number
  logoUrl?: string
  country?: string
}

export default function HomeFacilityTile({
  id,
  name,
  type,
  city,
  averageRating,
  totalReviews,
  logoUrl,
  country,
}: HomeFacilityTileProps) {
  const t = useTranslations()
  const typeLabel = t(`facilities.types.${type}` as 'facilities.types.CLINIC')

  return (
    <article className="mpi-card-hover p-5 flex flex-col h-full snap-start shrink-0 w-[min(100%,290px)] lg:w-auto">
      <Link href={`/facilities/${id}`} className="flex items-center gap-3 mb-3 group/profile">
        <div className="relative w-14 h-14 rounded-2xl bg-gradient-to-br from-primary/20 to-accent/10 border border-primary/20 flex items-center justify-center shrink-0 overflow-hidden">
          {logoUrl ? (
            <Image src={logoUrl} alt={name} fill className="object-cover" unoptimized loading="lazy" />
          ) : (
            <HomeIcon name="hospital" className="w-6 h-6 text-accent" />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <h3 className="font-bold text-white text-sm truncate group-hover/profile:text-accent transition-colors">
            {name}
          </h3>
          <Badge variant="accent" className="mt-1 text-[10px]">{typeLabel}</Badge>
          <p className="text-slate-500 text-[11px] mt-1 truncate inline-flex items-center gap-1 max-w-full">
            <HomeIcon name="pin" className="w-3 h-3 shrink-0" />
            <span className="truncate">{[city, country].filter(Boolean).join(' · ')}</span>
          </p>
        </div>
      </Link>

      <div className="flex flex-wrap items-center gap-2 mb-3">
        <span className="mpi-trust-badge">✓ {t('home.verified_facility')}</span>
      </div>

      <div className="flex items-center gap-2 text-xs mb-4">
        <span className="text-warning font-semibold inline-flex items-center gap-1">
          <HomeIcon name="star" className="w-3.5 h-3.5" filled />
          {averageRating.toFixed(1)}
        </span>
        <span className="text-slate-500">({totalReviews})</span>
      </div>

      <Link
        href={`/facilities/${id}`}
        className="mt-auto text-center py-3 min-h-[48px] flex items-center justify-center text-sm font-bold bg-medical/15 hover:bg-medical/25 border border-medical/35 text-medical-mint rounded-2xl transition-all mpi-btn-ripple"
      >
        {t('home.facility_view')}
      </Link>
    </article>
  )
}
