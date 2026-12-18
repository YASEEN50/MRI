import LegalPageLayout from '@/components/layout/LegalPageLayout'
import { getLocale, getTranslations } from 'next-intl/server'
import Link from 'next/link'

export default async function ContactPage() {
  const locale = await getLocale()
  const t = await getTranslations('legalPages.contact')

  return (
    <LegalPageLayout locale={locale} title={t('title')} subtitle={t('subtitle')}>
      <h2>{t('supportTitle')}</h2>
      <p>
        {t('supportPrefix')}{' '}
        <Link href="/dashboard/support" className="text-accent hover:underline">
          {t('supportCenterLink')}
        </Link>
      </p>
      <p className="text-slate-400 text-sm">
        {t('emailPrefix')}{' '}
        <a href="mailto:support@mri.app">support@mri.app</a>
      </p>
      <h2>{t('verifyTitle')}</h2>
      <p>
        {t('verifyPrefix')}{' '}
        <Link href="/dashboard/admin/pending">{t('verifyLink')}</Link> {t('verifySuffix')}
      </p>
      <h2>{t('responseTitle')}</h2>
      <p>{t('responseText')}</p>
    </LegalPageLayout>
  )
}
