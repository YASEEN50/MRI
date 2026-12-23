'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { followerGrowth } from '@/lib/follows/rules'

interface Insights {
  total: number
  last7Days: number
  last30Days: number
  publications: number
  publicationLikes: number
  publicationViews: number
}

/**
 * Aggregate-only follower impact for the doctor/facility dashboard.
 * Follower names are never shown.
 */
export default function FollowerInsights({ className = '' }: { className?: string }) {
  const t = useTranslations('follows')
  const [insights, setInsights] = useState<Insights | null>(null)

  useEffect(() => {
    let active = true
    fetch('/api/follows/insights')
      .then((r) => r.json())
      .then((json) => {
        if (active && json?.success) setInsights(json.data as Insights)
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [])

  if (!insights) return null
  const growth30 = followerGrowth({ total: insights.total, joinedInWindow: insights.last30Days })

  const stats = [
    { label: t('insightsFollowers'), value: insights.total, icon: '👥' },
    { label: t('insightsNew7Days'), value: `+${insights.last7Days}`, icon: '📈' },
    {
      label: t('insightsNew30Days'),
      value: growth30.percent !== null ? `+${growth30.joined} (${growth30.percent}%)` : `+${growth30.joined}`,
      icon: '🗓️',
    },
    ...(insights.publications > 0
      ? [
          { label: t('insightsPublicationLikes'), value: insights.publicationLikes, icon: '❤️' },
          { label: t('insightsPublicationViews'), value: insights.publicationViews, icon: '👁' },
        ]
      : []),
  ]

  return (
    <div className={`rounded-2xl p-5 mpi-card ${className}`}>
      <h3 className="text-white font-semibold mb-1 text-sm">{t('insightsTitle')}</h3>
      <p className="text-slate-500 text-xs mb-4">{t('insightsPrivacyNote')}</p>
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        {stats.map((stat) => (
          <div key={stat.label} className="rounded-xl p-3 text-center bg-white/5">
            <span className="text-xl block mb-1">{stat.icon}</span>
            <p className="text-white font-bold text-lg">{stat.value}</p>
            <p className="text-slate-500 text-xs">{stat.label}</p>
          </div>
        ))}
      </div>
    </div>
  )
}
