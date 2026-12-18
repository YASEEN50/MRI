import LegalPageLayout from '@/components/layout/LegalPageLayout'
import { getLocale, getTranslations } from 'next-intl/server'

export default async function AboutPage() {
  const locale = await getLocale()
  const t = await getTranslations('legalPages.about')

  return (
    <LegalPageLayout locale={locale} title={t('title')} subtitle={t('subtitle')}>
      <h2>{t('visionTitle')}</h2>
      <p>{t('visionText')}</p>
      <h2>{t('offerTitle')}</h2>
      <ul>
        <li>{t('offer1')}</li>
        <li>{t('offer2')}</li>
        <li>{t('offer3')}</li>
        <li>{t('offer4')}</li>
      </ul>
      <h2>{t('trustTitle')}</h2>
      <p>{t('trustText')}</p>
    </LegalPageLayout>
  )
}
