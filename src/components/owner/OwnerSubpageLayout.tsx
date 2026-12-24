'use client'
import { usePathname, useRouter } from 'next/navigation'
import { navigateBack } from '@/lib/navigation/nav-history'
import { useTranslations } from 'next-intl'
import Navbar from '@/components/common/Navbar'
import { useAppLocale } from '@/hooks/useAppLocale'

interface OwnerSubpageLayoutProps {
  title: string
  subtitle?: string
  children: React.ReactNode
  maxWidth?: '2xl' | '4xl' | '7xl'
  backHref?: string
  backLabel?: string
}

const WIDTH: Record<NonNullable<OwnerSubpageLayoutProps['maxWidth']>, string> = {
  '2xl': 'max-w-2xl',
  '4xl': 'max-w-4xl',
  '7xl': 'max-w-7xl',
}

export default function OwnerSubpageLayout({
  title, subtitle, children, maxWidth = '2xl', backHref = '/owner', backLabel,
}: OwnerSubpageLayoutProps) {
  const { locale, dir } = useAppLocale()
  const router = useRouter()
  const pathname = usePathname()
  const tw = useTranslations('widgetsExtra')
  const backArrow = dir === 'rtl' ? '→' : '←'
  const resolvedBack = backLabel ?? `${backArrow} ${tw('ownerPanelBack')}`
  return (
    <div className="min-h-screen bg-background" dir={dir}>
      <Navbar locale={locale} />
      <div className={`${WIDTH[maxWidth]} mx-auto px-4 sm:px-6 py-8`}>
        <div className="mb-3">
          <button
            type="button"
            onClick={() => navigateBack(router, backHref, pathname)}
            className="text-slate-400 hover:text-white text-xs sm:text-sm transition-colors inline-flex items-center gap-1"
          >
            {resolvedBack}
          </button>
        </div>
        <div className="mb-8">
          <h1 className="text-2xl font-bold text-white">{title}</h1>
          {subtitle && <p className="text-slate-400 text-sm mt-1">{subtitle}</p>}
        </div>
        {children}
      </div>
    </div>
  )
}
