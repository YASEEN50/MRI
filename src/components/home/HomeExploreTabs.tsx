'use client'

import { useEffect, useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'

type ExploreTab = 'doctors' | 'facilities' | 'publications'

interface HomeExploreTabsProps {
  doctorsNode: ReactNode
  facilitiesNode: ReactNode
  publicationsNode: ReactNode
}

function TabIcon({ id }: { id: ExploreTab }) {
  const props = {
    className: 'w-4 h-4 shrink-0',
    fill: 'none',
    viewBox: '0 0 24 24',
    stroke: 'currentColor',
    strokeWidth: 1.9,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true,
  }
  if (id === 'doctors') {
    return (
      <svg {...props}>
        <path d="M6 4v5a4 4 0 008 0V4" />
        <path d="M10 13v2a5 5 0 0010 0v-2" />
        <circle cx="20" cy="11" r="2" />
      </svg>
    )
  }
  if (id === 'facilities') {
    return (
      <svg {...props}>
        <path d="M3 21h18M5 21V7l7-4 7 4v14" />
        <path d="M9 11h6M12 8v6" />
      </svg>
    )
  }
  return (
    <svg {...props}>
      <path d="M4 5a2 2 0 012-2h9l5 5v11a2 2 0 01-2 2H6a2 2 0 01-2-2V5z" />
      <path d="M8 13h8M8 17h5M14 3v5h5" />
    </svg>
  )
}

const HASH_TO_TAB: Record<string, ExploreTab> = {
  '#featured-doctors': 'doctors',
  '#featured-facilities': 'facilities',
  '#publications': 'publications',
}

export default function HomeExploreTabs({
  doctorsNode,
  facilitiesNode,
  publicationsNode,
}: HomeExploreTabsProps) {
  const t = useTranslations('home')
  const [active, setActive] = useState<ExploreTab>('doctors')

  useEffect(() => {
    const mapped = HASH_TO_TAB[window.location.hash]
    if (mapped) setActive(mapped)
  }, [])

  const tabs: Array<{ id: ExploreTab; label: string }> = [
    { id: 'doctors', label: t('jump_doctors') },
    { id: 'facilities', label: t('jump_facilities') },
    { id: 'publications', label: t('jump_publications') },
  ]

  return (
    <div>
      <div
        role="tablist"
        aria-label={t('jump_nav_label')}
        className="grid grid-cols-3 gap-1.5 p-1.5 mb-6 rounded-2xl bg-surface-elevated/80 border border-white/[0.08] max-w-md mx-auto sm:mx-0"
      >
        {tabs.map((tab) => {
          const isActive = active === tab.id
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              aria-controls={`explore-panel-${tab.id}`}
              onClick={() => setActive(tab.id)}
              className={`inline-flex items-center justify-center gap-1.5 px-2 sm:px-3 py-2.5 min-h-[42px] rounded-xl text-xs sm:text-sm font-semibold transition-all ${
                isActive
                  ? 'bg-primary text-white shadow-md shadow-primary/25'
                  : 'text-slate-400 hover:text-white hover:bg-white/[0.04]'
              }`}
            >
              <TabIcon id={tab.id} />
              <span className="truncate">{tab.label}</span>
            </button>
          )
        })}
      </div>

      <div
        id="explore-panel-doctors"
        role="tabpanel"
        className={active === 'doctors' ? 'block animate-fade-in' : 'hidden'}
      >
        {doctorsNode}
      </div>

      <div
        id="explore-panel-facilities"
        role="tabpanel"
        className={active === 'facilities' ? 'block animate-fade-in' : 'hidden'}
      >
        {facilitiesNode}
      </div>

      <div
        id="explore-panel-publications"
        role="tabpanel"
        className={active === 'publications' ? 'block animate-fade-in' : 'hidden'}
      >
        {publicationsNode}
      </div>
    </div>
  )
}
