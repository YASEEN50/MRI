'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import DashboardShell from '@/components/dashboard/DashboardShell'
import FollowButton from '@/components/follows/FollowButton'
import PublicationLikeButton from '@/components/follows/PublicationLikeButton'
import { useAppLocale } from '@/hooks/useAppLocale'
import { filterAndSortFollows, type FollowSortKey } from '@/lib/follows/rules'
import { cn } from '@/lib/cn'

export interface FollowedProfile {
  followId: string
  targetType: 'DOCTOR' | 'FACILITY'
  targetId: string
  name: string
  subtitle: string
  city: string | null
  avatarUrl: string | null
  rating: number
  totalReviews: number
  followerCount: number
  followedAt: string
  notificationsMuted: boolean
  latestPublication: { id: string; title: string; publishedAt: string | null } | null
}

export interface FeedItem {
  id: string
  title: string
  excerpt: string
  type: string
  coverUrl: string | null
  viewCount: number
  likeCount: number
  liked: boolean
  publishedAt: string | null
  doctorId: string
  doctorName: string
  doctorSpecialty: string
  viaFacilityName: string | null
}

interface Settings {
  mutedAll: boolean
  notifyPublications: boolean
  notifyAvailability: boolean
}

type Tab = 'profiles' | 'feed' | 'settings'

export default function FollowingClient({
  profiles: initialProfiles,
  feed,
  initialSettings,
}: {
  profiles: FollowedProfile[]
  feed: FeedItem[]
  initialSettings: Settings
}) {
  const t = useTranslations('follows')
  const { dateLocale } = useAppLocale()
  const [tab, setTab] = useState<Tab>('profiles')
  const [profiles, setProfiles] = useState(initialProfiles)
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<FollowSortKey>('recent')
  const [settings, setSettings] = useState(initialSettings)

  const visible = useMemo(
    () => filterAndSortFollows(profiles, query, sort),
    [profiles, query, sort],
  )

  async function toggleMute(profile: FollowedProfile) {
    const muted = !profile.notificationsMuted
    setProfiles((prev) =>
      prev.map((p) => (p.followId === profile.followId ? { ...p, notificationsMuted: muted } : p)),
    )
    try {
      const res = await fetch('/api/follows/mute', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetType: profile.targetType, targetId: profile.targetId, muted }),
      })
      if (!res.ok) throw new Error('mute failed')
    } catch {
      setProfiles((prev) =>
        prev.map((p) =>
          p.followId === profile.followId ? { ...p, notificationsMuted: !muted } : p,
        ),
      )
    }
  }

  async function updateSettings(patch: Partial<Settings>) {
    const previous = settings
    setSettings({ ...settings, ...patch })
    try {
      const res = await fetch('/api/follows/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      })
      const json = await res.json().catch(() => null)
      if (!res.ok || !json?.success) throw new Error('settings failed')
      setSettings(json.data as Settings)
    } catch {
      setSettings(previous)
    }
  }

  const tabs: Array<{ key: Tab; label: string }> = [
    { key: 'profiles', label: t('tabProfiles') },
    { key: 'feed', label: t('tabFeed') },
    { key: 'settings', label: t('tabSettings') },
  ]

  return (
    <DashboardShell>
      <div className="max-w-4xl mx-auto px-4 sm:px-6 py-12">
        <h1 className="text-2xl font-bold text-white mb-1">{t('pageTitle')}</h1>
        <p className="text-slate-400 text-sm mb-6">{t('pageSubtitle')}</p>

        <div className="flex flex-wrap gap-2 mb-6">
          {tabs.map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => setTab(item.key)}
              className={cn(
                'px-4 py-2 rounded-xl text-sm font-medium border transition-all',
                tab === item.key
                  ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                  : 'border-white/10 bg-white/[0.03] text-slate-400 hover:text-white',
              )}
            >
              {item.label}
            </button>
          ))}
        </div>

        {tab === 'profiles' && (
          <>
            <div className="flex flex-col sm:flex-row gap-3 mb-6">
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t('searchPlaceholder')}
                className="flex-1 bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white text-sm placeholder-slate-500 focus:outline-none focus:border-emerald-500/50"
              />
              <select
                value={sort}
                onChange={(e) => setSort(e.target.value as FollowSortKey)}
                aria-label={t('sortLabel')}
                className="bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white text-sm focus:outline-none"
              >
                <option value="recent">{t('sortRecent')}</option>
                <option value="name">{t('sortName')}</option>
                <option value="rating">{t('sortRating')}</option>
              </select>
            </div>

            {profiles.length === 0 ? (
              <div className="text-center py-16 mpi-card rounded-2xl px-6">
                <div className="text-4xl mb-3">👥</div>
                <p className="text-white font-semibold mb-1">{t('emptyTitle')}</p>
                <p className="text-slate-400 text-sm mb-5">{t('emptyBody')}</p>
                <div className="flex justify-center gap-2">
                  <Link href="/doctors" className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-medium rounded-xl">
                    {t('browseDoctors')}
                  </Link>
                  <Link href="/facilities" className="px-4 py-2.5 bg-white/5 hover:bg-white/10 border border-white/10 text-slate-200 text-sm font-medium rounded-xl">
                    {t('browseFacilities')}
                  </Link>
                </div>
              </div>
            ) : visible.length === 0 ? (
              <div className="text-center py-12 text-slate-400">{t('noSearchResults')}</div>
            ) : (
              <div className="space-y-4">
                {visible.map((profile) => {
                  const profileHref =
                    profile.targetType === 'DOCTOR'
                      ? `/doctors/${profile.targetId}`
                      : `/facilities/${profile.targetId}`
                  return (
                    <div key={profile.followId} className="mpi-card rounded-2xl p-5">
                      <div className="flex items-start gap-4">
                        <div className="w-14 h-14 rounded-xl bg-gradient-to-br from-primary/20 to-accent/15 border border-primary/20 flex items-center justify-center flex-shrink-0 overflow-hidden text-xl">
                          {profile.avatarUrl ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={profile.avatarUrl} alt={profile.name} className="w-full h-full object-cover" />
                          ) : (
                            <span>{profile.targetType === 'DOCTOR' ? '👨‍⚕️' : '🏥'}</span>
                          )}
                        </div>
                        <div className="flex-1 min-w-0">
                          <Link href={profileHref} className="font-bold text-white hover:text-accent transition-colors">
                            {profile.name}
                          </Link>
                          <p className="text-primary-400 text-sm mt-0.5">{profile.subtitle}</p>
                          <p className="text-slate-500 text-xs mt-1">
                            ⭐ {profile.rating.toFixed(1)} ({profile.totalReviews})
                            {profile.city ? ` · 📍 ${profile.city}` : ''}
                            {' · '}👥 {t('followersCount', { count: profile.followerCount })}
                          </p>
                          {profile.latestPublication && (
                            <Link
                              href={`/publications/${profile.latestPublication.id}`}
                              className="block text-sm text-slate-300 hover:text-white mt-2 truncate"
                            >
                              📝 {t('latestPublication')}: {profile.latestPublication.title}
                            </Link>
                          )}
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 mt-4">
                        <Link
                          href={`${profileHref}?book=true`}
                          className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-medium rounded-xl transition-all"
                        >
                          {t('bookNow')}
                        </Link>
                        <button
                          type="button"
                          onClick={() => void toggleMute(profile)}
                          className={cn(
                            'px-3 py-2 rounded-xl text-xs border transition-all',
                            profile.notificationsMuted
                              ? 'border-amber-500/40 bg-amber-500/10 text-amber-300'
                              : 'border-white/10 bg-white/5 text-slate-300 hover:text-white',
                          )}
                        >
                          {profile.notificationsMuted ? `🔕 ${t('muted')}` : `🔔 ${t('mute')}`}
                        </button>
                        <FollowButton
                          targetType={profile.targetType}
                          targetId={profile.targetId}
                          initialFollowing
                          initialFollowerCount={profile.followerCount}
                          isAuthenticated
                          variant="compact"
                          showCount={false}
                          onChange={(following) => {
                            if (!following) {
                              setProfiles((prev) => prev.filter((p) => p.followId !== profile.followId))
                            }
                          }}
                        />
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </>
        )}

        {tab === 'feed' && (
          <>
            {feed.length === 0 ? (
              <div className="text-center py-16 mpi-card rounded-2xl px-6">
                <div className="text-4xl mb-3">📝</div>
                <p className="text-white font-semibold mb-1">{t('feedEmptyTitle')}</p>
                <p className="text-slate-400 text-sm">{t('feedEmptyBody')}</p>
              </div>
            ) : (
              <div className="space-y-4">
                {feed.map((item) => (
                  <article key={item.id} className="mpi-card rounded-2xl p-5">
                    <p className="text-xs text-slate-500 mb-1">
                      <Link href={`/doctors/${item.doctorId}`} className="text-accent hover:text-white">
                        {item.doctorName}
                      </Link>
                      {' · '}{item.doctorSpecialty}
                      {item.viaFacilityName ? ` · ${t('viaFacility', { name: item.viaFacilityName })}` : ''}
                      {item.publishedAt
                        ? ` · ${new Date(item.publishedAt).toLocaleDateString(dateLocale)}`
                        : ''}
                    </p>
                    <Link href={`/publications/${item.id}`} className="block">
                      <h3 className="font-bold text-white hover:text-accent transition-colors">{item.title}</h3>
                      {item.excerpt && (
                        <p className="text-slate-400 text-sm mt-1 leading-relaxed">{item.excerpt}</p>
                      )}
                    </Link>
                    <div className="flex items-center gap-3 mt-4">
                      <PublicationLikeButton
                        publicationId={item.id}
                        initialLiked={item.liked}
                        initialLikeCount={item.likeCount}
                        isAuthenticated
                      />
                      <span className="text-xs text-slate-500">👁 {item.viewCount}</span>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </>
        )}

        {tab === 'settings' && (
          <div className="mpi-card rounded-2xl p-5 space-y-4">
            <h2 className="text-white font-semibold">{t('settingsTitle')}</h2>
            {(
              [
                { key: 'mutedAll', label: t('settingMutedAll'), desc: t('settingMutedAllDesc') },
                { key: 'notifyPublications', label: t('settingPublications'), desc: t('settingPublicationsDesc') },
                { key: 'notifyAvailability', label: t('settingAvailability'), desc: t('settingAvailabilityDesc') },
              ] as Array<{ key: keyof Settings; label: string; desc: string }>
            ).map((row) => (
              <label
                key={row.key}
                className="flex items-center justify-between gap-4 rounded-xl bg-white/5 border border-white/10 px-4 py-3 cursor-pointer"
              >
                <span>
                  <span className="block text-white text-sm font-medium">{row.label}</span>
                  <span className="block text-slate-500 text-xs mt-0.5">{row.desc}</span>
                </span>
                <input
                  type="checkbox"
                  checked={settings[row.key]}
                  onChange={(e) => void updateSettings({ [row.key]: e.target.checked })}
                  className="w-5 h-5 accent-emerald-500 flex-shrink-0"
                />
              </label>
            ))}
            <p className="text-slate-500 text-xs">{t('settingsNote')}</p>
          </div>
        )}
      </div>
    </DashboardShell>
  )
}
