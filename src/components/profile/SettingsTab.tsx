'use client'
// src/components/profile/SettingsTab.tsx

import { useTranslations } from 'next-intl'
import AccountLinkingCard from '@/components/profile/AccountLinkingCard'
import PrivacyDataCard from '@/components/profile/PrivacyDataCard'
import { LanguageDropdown } from '@/components/i18n/LanguageDropdown'

export default function SettingsTab({
  userEmail,
  piUsername,
  piUid,
  hasPassword = false,
}: {
  userEmail?: string | null
  piUsername?: string | null
  piUid?: string | null
  hasPassword?: boolean
}) {
  const t = useTranslations('profile.settings')
  return (
    <div className="space-y-4">
      <section className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 sm:p-5">
        <h3 className="text-base font-semibold text-white">{t('languageTitle')}</h3>
        <p className="mt-1 text-sm text-slate-400">{t('languageDesc')}</p>
        <div className="mt-4 [&>div]:block">
          <LanguageDropdown variant="settings" />
        </div>
      </section>
      <AccountLinkingCard userEmail={userEmail} piUsername={piUsername} piUid={piUid} />
      <PrivacyDataCard hasPassword={hasPassword || !!userEmail} />
    </div>
  )
}
