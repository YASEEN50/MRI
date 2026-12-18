import LegalPageLayout from '@/components/layout/LegalPageLayout'
import { getLocale, getTranslations } from 'next-intl/server'

export default async function PrivacyPage() {
  const locale = await getLocale()
  const t = await getTranslations('legalPages.privacy')

  return (
    <LegalPageLayout locale={locale} title={t('title')} subtitle={t('subtitle')}>
      <h2>{t('collectTitle')}</h2>
      <ul>
        <li>{t('collect1')}</li>
        <li>{t('collect2')}</li>
        <li>{t('collect3')}</li>
        <li>{t('collect4')}</li>
      </ul>
      <h2>{t('piTitle')}</h2>
      <p>{t('piText')}</p>
      <h2>{t('useTitle')}</h2>
      <ul>
        <li>{t('use1')}</li>
        <li>{t('use2')}</li>
        <li>{t('use3')}</li>
        <li>{t('use4')}</li>
      </ul>
      <h2>{t('securityTitle')}</h2>
      <p>{t('securityText')}</p>
      <h2>{t('rightsTitle')}</h2>
      <p>{t('rightsText')}</p>
    </LegalPageLayout>
  )
}
