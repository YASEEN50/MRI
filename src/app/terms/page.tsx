import LegalPageLayout from '@/components/layout/LegalPageLayout'
import { getLocale, getTranslations } from 'next-intl/server'

export default async function TermsPage() {
  const locale = await getLocale()
  const t = await getTranslations('legalPages.terms')

  return (
    <LegalPageLayout locale={locale} title={t('title')} subtitle={t('subtitle')}>
      <h2>{t('s1Title')}</h2>
      <p>{t('s1Text')}</p>
      <h2>{t('s2Title')}</h2>
      <p>{t('s2Text')}</p>
      <h2>{t('s3Title')}</h2>
      <p>{t('s3Text')}</p>
      <h2>{t('s4Title')}</h2>
      <ul>
        <li>{t('s4Item1')}</li>
        <li>{t('s4Item2')}</li>
        <li>{t('s4Item3')}</li>
        <li>{t('s4Item4')}</li>
        <li>{t('s4Item5')}</li>
      </ul>
      <h2>{t('s5Title')}</h2>
      <p>{t('s5Text')}</p>
      <h2>{t('s6Title')}</h2>
      <p>{t('s6Text')}</p>
      <h2>{t('s7Title')}</h2>
      <p>{t('s7Text')}</p>
    </LegalPageLayout>
  )
}
