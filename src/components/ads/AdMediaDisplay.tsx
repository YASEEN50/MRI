'use client'

import { useRef, useState } from 'react'

interface AdMediaDisplayProps {
  title: string
  mediaType?: string | null
  imageUrl?: string | null
  videoUrl?: string | null
  posterUrl?: string | null
  className?: string
  aspectClassName?: string
  showVideoControls?: boolean
  autoPlayMuted?: boolean
}

export default function AdMediaDisplay({
  title,
  mediaType,
  imageUrl,
  videoUrl,
  posterUrl,
  className = '',
  aspectClassName = 'aspect-[16/9]',
  showVideoControls = true,
  autoPlayMuted = true,
}: AdMediaDisplayProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const [imgFailed, setImgFailed] = useState(false)
  const [videoFailed, setVideoFailed] = useState(false)
  const [playing, setPlaying] = useState(autoPlayMuted)
  const [muted, setMuted] = useState(true)

  const hasVideo = Boolean(videoUrl && !videoFailed && (mediaType === 'VIDEO' || !imageUrl || mediaType == null))
  const hasImage = Boolean(imageUrl && !imgFailed)

  if (!hasVideo && !hasImage) return null

  function togglePlay(e: React.MouseEvent<HTMLButtonElement>) {
    e.preventDefault()
    e.stopPropagation()
    const el = videoRef.current
    if (!el) return
    if (el.paused) {
      void el.play().catch(() => {})
      setPlaying(true)
    } else {
      el.pause()
      setPlaying(false)
    }
  }

  function toggleMute(e: React.MouseEvent<HTMLButtonElement>) {
    e.preventDefault()
    e.stopPropagation()
    const el = videoRef.current
    if (!el) return
    el.muted = !el.muted
    setMuted(el.muted)
  }

  return (
    <div className={`relative overflow-hidden bg-slate-900/80 ${aspectClassName} ${className}`}>
      {hasVideo ? (
        <>
          <video
            ref={videoRef}
            src={videoUrl!}
            poster={posterUrl || imageUrl || undefined}
            muted={muted}
            loop
            playsInline
            autoPlay={autoPlayMuted}
            preload="metadata"
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            onError={() => setVideoFailed(true)}
            className="w-full h-full object-cover"
          />
          {showVideoControls && (
            <div className="absolute bottom-2 end-2 flex items-center gap-1.5 z-10">
              <button
                type="button"
                onClick={togglePlay}
                aria-label={playing ? 'Pause video' : 'Play video'}
                className="w-8 h-8 rounded-full bg-slate-950/70 backdrop-blur border border-white/20 text-white flex items-center justify-center hover:bg-slate-900/90 transition-colors"
              >
                {playing ? (
                  <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
                    <rect x="6" y="4" width="4" height="16" rx="1" />
                    <rect x="14" y="4" width="4" height="16" rx="1" />
                  </svg>
                ) : (
                  <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
                    <path d="M8 5v14l11-7z" />
                  </svg>
                )}
              </button>
              <button
                type="button"
                onClick={toggleMute}
                aria-label={muted ? 'Unmute video' : 'Mute video'}
                className="w-8 h-8 rounded-full bg-slate-950/70 backdrop-blur border border-white/20 text-white flex items-center justify-center hover:bg-slate-900/90 transition-colors"
              >
                {muted ? (
                  <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                    <path d="M11 5L6 9H2v6h4l5 4V5z" />
                    <line x1="23" y1="9" x2="17" y2="15" />
                    <line x1="17" y1="9" x2="23" y2="15" />
                  </svg>
                ) : (
                  <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                    <path d="M11 5L6 9H2v6h4l5 4V5z" />
                    <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
                    <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
                  </svg>
                )}
              </button>
            </div>
          )}
        </>
      ) : (
        /* eslint-disable-next-line @next/next/no-img-element */
        <img
          src={imageUrl!}
          alt={title}
          loading="lazy"
          onError={() => setImgFailed(true)}
          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
        />
      )}
    </div>
  )
}
