'use client'

import { useState } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { cn } from '@/lib/cn'

interface Props {
  targetType: 'DOCTOR' | 'FACILITY'
  targetId: string
  initialFollowing: boolean
  initialFollowerCount: number
  isAuthenticated: boolean
  isSelf?: boolean
  variant?: 'full' | 'compact'
  showCount?: boolean
  className?: string
  onChange?: (following: boolean, followerCount: number) => void
}

export default function FollowButton({
  targetType,
  targetId,
  initialFollowing,
  initialFollowerCount,
  isAuthenticated,
  isSelf = false,
  variant = 'full',
  showCount = true,
  className = '',
  onChange,
}: Props) {
  const t = useTranslations('follows')
  const router = useRouter()
  const pathname = usePathname()
  const [following, setFollowing] = useState(initialFollowing)
  const [followerCount, setFollowerCount] = useState(initialFollowerCount)
  const [busy, setBusy] = useState(false)
  const [hovering, setHovering] = useState(false)
  const [error, setError] = useState(false)

  if (isSelf) {
    return showCount ? (
      <span className={cn('inline-flex items-center gap-1.5 text-sm text-slate-400', className)}>
        👥 {t('followersCount', { count: followerCount })}
      </span>
    ) : null
  }

  async function handleClick() {
    if (busy) return
    if (!isAuthenticated) {
      const callbackUrl = pathname || '/'
      router.push(`/login?callbackUrl=${encodeURIComponent(callbackUrl)}`)
      return
    }
    const previousFollowing = following
    const previousCount = followerCount
    // Optimistic update, rolled back on failure.
    setFollowing(!previousFollowing)
    setFollowerCount(Math.max(0, previousCount + (previousFollowing ? -1 : 1)))
    setBusy(true)
    setError(false)
    try {
      const res = await fetch('/api/follows/toggle', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetType, targetId }),
      })
      const json = await res.json().catch(() => null)
      if (!res.ok || !json?.success) throw new Error('toggle failed')
      setFollowing(Boolean(json.data.following))
      setFollowerCount(Number(json.data.followerCount))
      onChange?.(Boolean(json.data.following), Number(json.data.followerCount))
    } catch {
      setFollowing(previousFollowing)
      setFollowerCount(previousCount)
      setError(true)
    } finally {
      setBusy(false)
    }
  }

  const label = following
    ? hovering
      ? t('unfollow')
      : t('following')
    : t('follow')

  return (
    <span className={cn('inline-flex items-center gap-2', className)}>
      <button
        type="button"
        onClick={handleClick}
        onMouseEnter={() => setHovering(true)}
        onMouseLeave={() => setHovering(false)}
        disabled={busy}
        aria-pressed={following}
        className={cn(
          'inline-flex items-center gap-1.5 rounded-xl font-medium transition-all disabled:opacity-60',
          variant === 'compact' ? 'px-3 py-1.5 text-xs' : 'px-5 py-2.5 text-sm',
          following
            ? hovering
              ? 'bg-rose-500/15 border border-rose-500/40 text-rose-300'
              : 'bg-emerald-500/15 border border-emerald-500/40 text-emerald-300'
            : 'bg-primary hover:bg-primary-400 text-white shadow-glow-primary',
        )}
      >
        <span aria-hidden>{following ? (hovering ? '✕' : '✓') : '＋'}</span>
        {label}
      </button>
      {showCount && (
        <span className="text-sm text-slate-400">
          👥 {t('followersCount', { count: followerCount })}
        </span>
      )}
      {error && <span className="text-xs text-rose-400">{t('errorRetry')}</span>}
    </span>
  )
}
