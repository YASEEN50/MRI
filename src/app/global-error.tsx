'use client'

import { useEffect, useState } from 'react'
import * as Sentry from '@sentry/nextjs'
import NextError from 'next/error'
import { getLocaleMeta, LOCALE_STORAGE_KEY } from '@/i18n/locales'

export default function GlobalError({
  error,
}: {
  error: Error & { digest?: string }
}) {
  const [meta, setMeta] = useState(() => getLocaleMeta('ar'))

  useEffect(() => {
    Sentry.captureException(error)
    try {
      const saved = window.localStorage.getItem(LOCALE_STORAGE_KEY)
      const cookieMatch = document.cookie.match(/(?:^|; )(?:NEXT_LOCALE|mri_locale)=([^;]+)/)
      const raw = saved || (cookieMatch ? decodeURIComponent(cookieMatch[1]) : navigator.language)
      setMeta(getLocaleMeta(raw))
    } catch {
      /* fallback to default locale */
    }
  }, [error])

  return (
    <html lang={meta.code} dir={meta.dir}>
      <body>
        <NextError statusCode={0} />
      </body>
    </html>
  )
}
