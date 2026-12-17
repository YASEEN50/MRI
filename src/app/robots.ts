// src/app/robots.ts
import type { MetadataRoute } from 'next'
import { resolveAppBaseUrl } from '@/lib/seo/base-url'

export default function robots(): MetadataRoute.Robots {
  const baseUrl = resolveAppBaseUrl()

  return {
    rules: [
      {
        userAgent: '*',
        allow: '/',
        disallow: [
          '/api/',
          '/dashboard/',
          '/owner/',
          '/admin/',
          '/onboarding/',
          '/profile',
          '/select-role',
          '/doctor/',
          '/facility/',
          '/appointments/',
          '/verify-email',
          '/reset-password',
        ],
      },
    ],
    sitemap: `${baseUrl}/sitemap.xml`,
  }
}
