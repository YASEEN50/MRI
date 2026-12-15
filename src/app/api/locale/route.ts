import { NextRequest, NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import { isCrossSiteAuthCookieMode } from '@/lib/auth/cookie-options'
import { normalizeLocale } from '@/i18n/locales'

export const runtime = 'nodejs'

const ONE_YEAR_SEC = 60 * 60 * 24 * 365

function buildLocaleCookieOptions() {
  const crossSite = isCrossSiteAuthCookieMode()
  const partitioned = crossSite && process.env.NEXTAUTH_COOKIE_PARTITIONED !== 'false'
  return {
    httpOnly: false,
    secure: crossSite || process.env.NODE_ENV === 'production',
    sameSite: (crossSite ? 'none' : 'lax') as 'none' | 'lax',
    path: '/',
    maxAge: ONE_YEAR_SEC,
    ...(partitioned ? { partitioned: true as const } : {}),
  }
}

export async function GET() {
  const store = await cookies()
  const locale = normalizeLocale(store.get('locale')?.value)
  return NextResponse.json({ success: true, locale })
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null) as { locale?: string } | null
  const locale = normalizeLocale(body?.locale)
  const res = NextResponse.json({ success: true, locale })
  res.cookies.set('locale', locale, buildLocaleCookieOptions())
  return res
}
