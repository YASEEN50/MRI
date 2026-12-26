// src/app/layout.tsx
import type { Metadata, Viewport } from 'next'
import { Suspense } from 'react'
import { getLocale, getMessages } from 'next-intl/server'
import { ClientLocaleProvider } from '@/components/i18n/ClientLocaleProvider'
import { isRtlLocale } from '@/i18n/locales'
import { SessionProvider } from '@/components/common/SessionProvider'
import ScrollRestoration from '@/components/common/ScrollRestoration'
import ChunkErrorRecovery from '@/components/common/ChunkErrorRecovery'
import { PiAuthProvider } from '@/components/auth/PiAuthProvider'
import { PiSdkScript } from '@/components/auth/PiSdkScript'
import { PiPushProvider } from '@/components/notifications/PiPushProvider'
import MobileBottomNav from '@/components/common/MobileBottomNav'
import { PI_BROWSER_REDIRECT_SCRIPT } from '@/lib/pi/pi-browser-redirect-script'
import { HYDRATION_GUARD_SCRIPT } from '@/lib/navigation/hydration-guard-script'
import { resolveAppBaseUrl } from '@/lib/seo/base-url'
import './globals.css'

import { Cairo, Inter } from 'next/font/google'

const cairo = Cairo({
  subsets: ['arabic', 'latin'],
  variable: '--font-cairo',
  display: 'swap',
})

const inter = Inter({
  subsets: ['latin'],
  variable: '--font-inter',
  display: 'swap',
})

export const viewport: Viewport = {
  viewportFit: 'cover',
}

export const metadata: Metadata = {
  metadataBase: new URL(resolveAppBaseUrl()),
  title: { default: 'MRI', template: '%s | MRI' },
  description: 'MRI — منصة طبية موثوقة تربط العملاء بالأطباء والمنشآت المعتمدة',
  manifest: '/site.webmanifest',
  icons: {
    icon: [
      { url: '/favicon.svg', type: 'image/svg+xml' },
      { url: '/icon-192.png', sizes: '192x192', type: 'image/png' },
    ],
    apple: '/apple-touch-icon.png',
  },
  openGraph: {
    type: 'website',
    siteName: 'MRI',
    title: 'MRI — Medical Platform',
    description: 'MRI — منصة طبية موثوقة تربط العملاء بالأطباء والمنشآت المعتمدة',
  },
  twitter: {
    card: 'summary',
    title: 'MRI — Medical Platform',
    description: 'MRI — منصة طبية موثوقة تربط العملاء بالأطباء والمنشآت المعتمدة',
  },
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const locale = await getLocale()
  const messages = await getMessages()
  const isRTL = isRtlLocale(locale)

  return (
    <html lang={locale} dir={isRTL ? 'rtl' : 'ltr'} suppressHydrationWarning>
      <head>
        {/* Pre-hydration stale-chunk guard: must run before any chunk
            loads, or a frozen SSR page can never recover itself. */}
        <script dangerouslySetInnerHTML={{ __html: HYDRATION_GUARD_SCRIPT }} />
        <script dangerouslySetInnerHTML={{ __html: PI_BROWSER_REDIRECT_SCRIPT }} />
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{if(document.requestStorageAccess&&/PiBrowser|pibrowser|minepi/i.test(navigator.userAgent||'')){document.requestStorageAccess().catch(function(){});}}catch(e){}})();`,
          }}
        />
      </head>
      <body
        suppressHydrationWarning
        className={`${cairo.variable} ${inter.variable} font-sans bg-background text-slate-100 antialiased`}
      >
        <ClientLocaleProvider
          initialLocale={locale}
          initialMessages={messages as Record<string, unknown>}
        >
          <SessionProvider>
            <PiAuthProvider>
              <Suspense fallback={null}>
                <ScrollRestoration />
              </Suspense>
              <ChunkErrorRecovery />
              {children}
              <MobileBottomNav />
              <PiPushProvider />
            </PiAuthProvider>
          </SessionProvider>
        </ClientLocaleProvider>
        <PiSdkScript />
      </body>
    </html>
  )
}
