import Link from 'next/link'
import HomeIcon, { type HomeIconName } from '@/components/home/HomeIcon'

interface HomeSectionHeaderProps {
  title: string
  subtitle?: string
  href?: string
  linkLabel?: string
  icon?: HomeIconName
}

export default function HomeSectionHeader({
  title,
  subtitle,
  href,
  linkLabel,
  icon,
}: HomeSectionHeaderProps) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3 mb-6">
      <div>
        <h2 className="text-xl sm:text-2xl font-bold text-white flex items-center gap-2.5">
          {icon && (
            <span className="w-8 h-8 rounded-xl bg-primary/15 border border-primary/25 flex items-center justify-center text-accent shrink-0">
              <HomeIcon name={icon} className="w-4 h-4" />
            </span>
          )}
          <span>{title}</span>
        </h2>
        {subtitle && <p className="text-slate-400 text-sm mt-1">{subtitle}</p>}
      </div>
      {href && linkLabel && (
        <Link
          href={href}
          className="text-sm text-accent hover:text-white transition-colors shrink-0"
        >
          {linkLabel} →
        </Link>
      )}
    </div>
  )
}
