'use client'

import { useState } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { cn } from '@/lib/cn'
import { nextLikeCount } from '@/lib/follows/rules'

interface Props {
  publicationId: string
  initialLiked: boolean
  initialLikeCount: number
  isAuthenticated: boolean
  className?: string
}

export default function PublicationLikeButton({
  publicationId,
  initialLiked,
  initialLikeCount,
  isAuthenticated,
  className = '',
}: Props) {
  const t = useTranslations('follows')
  const router = useRouter()
  const pathname = usePathname()
  const [liked, setLiked] = useState(initialLiked)
  const [likeCount, setLikeCount] = useState(initialLikeCount)
  const [busy, setBusy] = useState(false)

  async function handleClick() {
    if (busy) return
    if (!isAuthenticated) {
      router.push(`/login?callbackUrl=${encodeURIComponent(pathname || '/publications')}`)
      return
    }
    const previousLiked = liked
    const previousCount = likeCount
    setLiked(!previousLiked)
    setLikeCount(nextLikeCount(previousCount, !previousLiked))
    setBusy(true)
    try {
      const res = await fetch(`/api/publications/${publicationId}/like`, { method: 'POST' })
      const json = await res.json().catch(() => null)
      if (!res.ok || !json?.success) throw new Error('like failed')
      setLiked(Boolean(json.data.liked))
      setLikeCount(Number(json.data.likeCount))
    } catch {
      setLiked(previousLiked)
      setLikeCount(previousCount)
    } finally {
      setBusy(false)
    }
  }

  return (
    <button
      type="button"
      onClick={handleClick}
      disabled={busy}
      aria-pressed={liked}
      aria-label={t(liked ? 'unlike' : 'like')}
      className={cn(
        'inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-sm transition-all disabled:opacity-60',
        liked
          ? 'bg-rose-500/15 border border-rose-500/40 text-rose-300'
          : 'bg-white/5 border border-white/10 text-slate-300 hover:border-rose-500/40 hover:text-rose-300',
        className,
      )}
    >
      <span aria-hidden>{liked ? '❤️' : '🤍'}</span>
      {likeCount}
    </button>
  )
}
