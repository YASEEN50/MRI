'use client'
// src/components/common/Footer.tsx

import Link from 'next/link'
import { useTranslations } from 'next-intl'

interface FooterProps {
  locale?: string
}

export default function Footer(_props: FooterProps) {
  const t = useTranslations('footer')
  const year = new Date().getFullYear()

  const quickLinks = [
    { href: '/doctors', label: t('links.doctors') },
    { href: '/facilities', label: t('links.facilities') },
    { href: '/publications', label: t('links.publications') },
    { href: '/consult-now', label: t('links.consultNow') },
  ]
  const supportLinks = [
    { href: '/dashboard/support', label: t('links.supportCenter') },
    { href: '/contact', label: t('links.contact') },
    { href: '/privacy', label: t('links.privacy') },
    { href: '/terms', label: t('links.terms') },
    { href: '/advertise', label: t('links.advertise') },
  ]
  const aboutLinks = [
    { href: '/about', label: t('links.about') },
    { href: '/register?site=full', label: t('links.register') },
    { href: '/login?site=full', label: t('links.login') },
  ]

  return (
    <footer className="border-t border-white/[0.06] bg-background-deep/60 mt-auto">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-10 mb-10">
          <div>
            <div className="flex items-center gap-2.5 mb-4">
              <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-primary to-accent flex items-center justify-center shadow-glow-primary">
                <svg className="w-4 h-4 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden>
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                    d="M4.318 6.318a4.5 4.5 0 000 6.364L12 20.364l7.682-7.682a4.5 4.5 0 00-6.364-6.364L12 7.636l-1.318-1.318a4.5 4.5 0 00-6.364 0z" />
                </svg>
              </div>
              <div>
                <span className="font-bold text-white text-lg leading-tight block">MRI</span>
                <span className="text-[11px] text-slate-400">{t('tagline')}</span>
              </div>
            </div>
            <p className="text-slate-500 text-sm leading-relaxed">{t('description')}</p>
          </div>
          <div>
            <h4 className="text-white font-semibold text-sm mb-4">{t('quickLinksTitle')}</h4>
            <ul className="space-y-2.5">
              {quickLinks.map(link => (
                <li key={link.href}>
                  <Link href={link.href} className="text-slate-500 hover:text-accent text-sm transition-colors">
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h4 className="text-white font-semibold text-sm mb-4">{t('supportTitle')}</h4>
            <ul className="space-y-2.5">
              {supportLinks.map(link => (
                <li key={link.href}>
                  <Link href={link.href} className="text-slate-500 hover:text-accent text-sm transition-colors">
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h4 className="text-white font-semibold text-sm mb-4">{t('aboutTitle')}</h4>
            <ul className="space-y-2.5 mb-5">
              {aboutLinks.map(link => (
                <li key={link.href}>
                  <Link href={link.href} className="text-slate-500 hover:text-accent text-sm transition-colors">
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
            <h4 className="text-white font-semibold text-sm mb-3">{t('poweredByTitle')}</h4>
            <p className="text-slate-500 text-sm">Pi Network</p>
          </div>
        </div>
        <div className="pt-8 border-t border-white/[0.06] flex flex-col sm:flex-row items-center justify-between gap-3 text-slate-600 text-xs">
          <p>© {year} MRI. {t('rights')}</p>
          <p className="text-slate-600">{t('builtFor')}</p>
        </div>
      </div>
    </footer>
  )
}
