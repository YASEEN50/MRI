'use client'

import { useState } from 'react'

interface AdMediaDisplayProps {
  title: string
  imageUrl?: string | null
  className?: string
  aspectClassName?: string
}

export default function AdMediaDisplay({
  title,
  imageUrl,
  className = '',
  aspectClassName = 'aspect-[16/9]',
}: AdMediaDisplayProps) {
  const [imgFailed, setImgFailed] = useState(false)

  if (!imageUrl || imgFailed) return null

  return (
    <div className={`relative overflow-hidden bg-slate-900/80 ${aspectClassName} ${className}`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={imageUrl}
        alt={title}
        loading="lazy"
        onError={() => setImgFailed(true)}
        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
      />
    </div>
  )
}
