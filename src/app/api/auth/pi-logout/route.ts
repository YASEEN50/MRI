import { NextRequest, NextResponse } from 'next/server'
import { getToken } from 'next-auth/jwt'
import { appendGuestModeCookie, appendSessionCookieClears } from '@/lib/auth/clear-session-cookies'
import { isCrossSiteAuthCookieMode, sessionCookieName } from '@/lib/auth/cookie-options'
import { invalidateUserSessions, revokeServerSession } from '@/lib/auth/active-account'
import { ok, serverError } from '@/lib/api-response'

/** Clear NextAuth session cookie + revoke DB session — Pi Browser iframe safe. */
export async function POST(req: NextRequest) {
  try {
    const secret = process.env.NEXTAUTH_SECRET
    if (secret) {
      const token =
        (await getToken({
          req,
          secret,
          cookieName: sessionCookieName(),
          secureCookie: isCrossSiteAuthCookieMode(),
        })) ??
        (await getToken({
          req,
          secret,
          cookieName: 'next-auth.session-token',
          secureCookie: false,
        }))

      if (token?.sessionId) {
        await revokeServerSession(String(token.sessionId))
      } else if (token?.id) {
        await invalidateUserSessions(String(token.id))
      }
    }

    const res = ok({ redirect: '/pi.html?logged_out=1' }) as NextResponse
    res.headers.set('Cache-Control', 'no-store, no-cache, must-revalidate')
    appendSessionCookieClears(res)
    return appendGuestModeCookie(res)
  } catch (err) {
    console.error('[POST /api/auth/pi-logout]', err)
    return serverError()
  }
}
