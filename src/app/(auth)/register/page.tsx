import type { Metadata } from 'next'
import { getTranslations } from 'next-intl/server'
import PiRegisterForm from '@/components/auth/PiRegisterForm'

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('auth')
  return {
    title: t('registerMetaTitle'),
    description: t('registerMetaDescription'),
  }
}

export default function RegisterPage() {
  return <PiRegisterForm />
}
