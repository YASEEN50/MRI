'use client'

import { useState, useEffect, useCallback } from 'react'
import { useSession } from 'next-auth/react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import DashboardShell from '@/components/dashboard/DashboardShell'
import { useAppLocale } from '@/hooks/useAppLocale'
import { DashboardIcon } from '@/components/dashboard/DashboardIcon'

interface FacilityReview {
  id: string
  rating: number
  comment: string | null
  createdAt: string
  clientName: string
  doctorName: string | null
}

export default function FacilityReviewsPage() {
  const { data: session, status } = useSession()
  const router = useRouter()
  const tf = useTranslations('dashboard.facility')
  const { dir, dateLocale } = useAppLocale()
  const backArrow = dir === 'rtl' ? '→' : '←'

  const [averageRating, setAverageRating] = useState(0)
  const [totalReviews, setTotalReviews] = useState(0)
  const [reviews, setReviews] = useState<FacilityReview[]>([])
  const [loading, setLoading] = useState(true)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch('/api/facility/reviews')
      const data = await res.json()
      if (data.data) {
        setAverageRating(Number(data.data.averageRating ?? 0))
        setTotalReviews(Number(data.data.totalReviews ?? 0))
        setReviews(data.data.reviews ?? [])
      }
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (status === 'unauthenticated') {
      router.push('/login')
      return
    }
    if (session && session.user.role !== 'FACILITY') {
      router.push('/unauthorized')
      return
    }
    if (session) void load()
  }, [session, status, router, load])

  return (
    <DashboardShell>
      <div className="max-w-4xl mx-auto px-4 sm:px-6 py-10">
        <div className="mb-8">
          <Link href="/dashboard/facility/overview" className="text-slate-400 hover:text-white text-sm">
            {backArrow} {tf('overview_title')}
          </Link>
          <h1 className="text-2xl font-bold text-white mt-2">{tf('reviews_title')}</h1>
          <p className="text-slate-400 text-sm mt-1">{tf('reviews_subtitle')}</p>
        </div>

        {loading ? (
          <div className="flex justify-center py-20">
            <div className="animate-spin w-8 h-8 border-2 border-teal-500 border-t-transparent rounded-full" />
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-4 mb-8">
              <div className="bg-amber-500/10 border border-amber-500/20 rounded-2xl p-5">
                <p className="text-3xl font-bold text-amber-400 inline-flex items-center gap-2"><DashboardIcon name="star" className="w-6 h-6" /> {averageRating.toFixed(1)}</p>
                <p className="text-slate-400 text-sm mt-1">{tf('stat_rating')}</p>
              </div>
              <div className="bg-white/[0.03] border border-white/[0.08] rounded-2xl p-5">
                <p className="text-3xl font-bold text-white">{totalReviews}</p>
                <p className="text-slate-400 text-sm mt-1">{tf('reviews_count_label')}</p>
              </div>
            </div>

            {reviews.length === 0 ? (
              <div className="text-center py-16 bg-white/[0.03] border border-white/[0.08] rounded-2xl">
                <div className="mb-3 flex justify-center text-amber-400"><DashboardIcon name="star" className="w-10 h-10" /></div>
                <p className="text-slate-400">{tf('reviews_empty')}</p>
              </div>
            ) : (
              <div className="space-y-3">
                {reviews.map((r) => (
                  <div
                    key={r.id}
                    className="bg-white/[0.03] border border-white/[0.08] rounded-2xl p-5"
                  >
                    <div className="flex items-center justify-between gap-3 mb-2">
                      <div>
                        <p className="text-white font-semibold text-sm">{r.clientName}</p>
                        {r.doctorName && (
                          <p className="text-emerald-400 text-xs mt-0.5">{r.doctorName}</p>
                        )}
                      </div>
                      <div className="text-amber-400 text-sm font-semibold">
                        {'★'.repeat(r.rating)}
                        <span className="text-slate-600">{'★'.repeat(Math.max(0, 5 - r.rating))}</span>
                      </div>
                    </div>
                    {r.comment && <p className="text-slate-300 text-sm mt-2">{r.comment}</p>}
                    <p className="text-slate-500 text-xs mt-2">
                      {new Date(r.createdAt).toLocaleDateString(dateLocale, {
                        year: 'numeric',
                        month: 'short',
                        day: 'numeric',
                      })}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </DashboardShell>
  )
}
