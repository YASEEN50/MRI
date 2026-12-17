'use client'
// src/app/doctor/verify/page.tsx
// إعادة توجيه إلى الملف الشخصي — رفع الوثائق في الشريط الجانبي

import { useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useAppLocale } from '@/hooks/useAppLocale'

export default function DoctorVerifyPage() {
  const router = useRouter()
  const { dir } = useAppLocale()
  const t = useTranslations('doctorVerify')

  useEffect(() => {
    router.replace('/profile')
  }, [router])

  return (
    <div className="min-h-screen bg-background flex flex-col items-center justify-center gap-3 px-4" dir={dir}>
      <div className="animate-spin w-8 h-8 border-2 border-primary border-t-transparent rounded-full" />
      <p className="text-sm text-slate-400">{t('redirecting')}</p>
    </div>
  )
}
