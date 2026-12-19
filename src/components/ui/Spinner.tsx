'use client'

import { useTranslations } from 'next-intl'
import { cn } from '@/lib/cn'

interface SpinnerProps {
  size?: 'sm' | 'md' | 'lg'
  className?: string
}

const sizes = { sm: 'w-4 h-4 border', md: 'w-8 h-8 border-2', lg: 'w-12 h-12 border-2' }

export default function Spinner({ size = 'md', className }: SpinnerProps) {
  const t = useTranslations('common')
  return (
    <div
      className={cn(
        'animate-spin rounded-full border-primary border-t-transparent',
        sizes[size],
        className,
      )}
      role="status"
      aria-label={t('loading')}
    />
  )
}
