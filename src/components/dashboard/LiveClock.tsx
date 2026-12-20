'use client'

import { memo, useEffect, useState } from 'react'

interface LiveClockProps {
  dateLocale: string
}

export const LiveClock = memo(function LiveClock({ dateLocale }: LiveClockProps) {
  const [time, setTime] = useState<Date>(() => new Date())

  useEffect(() => {
    const id = window.setInterval(() => setTime(new Date()), 1000)
    return () => window.clearInterval(id)
  }, [])

  return (
    <div
      className="hidden sm:flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-mono tabular-nums bg-primary/10 border border-primary/20 text-accent"
      dir="ltr"
      suppressHydrationWarning
    >
      <span className="w-2 h-2 rounded-full bg-accent animate-pulse inline-block" />
      <span suppressHydrationWarning>
        {time.toLocaleTimeString(dateLocale, {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        })}
      </span>
    </div>
  )
})
