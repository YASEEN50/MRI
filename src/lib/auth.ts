import { NextAuthOptions } from 'next-auth'
import { JWT } from 'next-auth/jwt'
import CredentialsProvider from 'next-auth/providers/credentials'
import { PrismaAdapter } from '@auth/prisma-adapter'
import { prisma } from '@/lib/prisma'
import { Role, ApprovalStatus } from '@prisma/client'
import { verifyPiAccessToken } from '@/lib/pi/verify-access-token'
import { resolvePiLoginUser } from '@/lib/auth/account-linking'
import { getApprovalStatus, getProfileCompleteness } from '@/lib/auth/session-helpers'
import { isCrossSiteAuthCookieMode, SESSION_MAX_AGE_SEC } from '@/lib/auth/cookie-options'
import { createServerSession, isUserSessionValid } from '@/lib/auth/active-account'

declare module 'next-auth' {
  interface Session {
    user: {
      id: string
      email?: string | null
      name?: string | null
      role: Role
      approvalStatus?: ApprovalStatus | null
      piUid?: string | null
      piUsername?: string | null
      isProfileComplete: boolean
      isOwnerPreview?: boolean
    }
  }
  interface User {
    id: string
    role: Role
    approvalStatus?: ApprovalStatus | null
    piUid?: string | null
    piUsername?: string | null
    isProfileComplete: boolean
    sessionId?: string
    isOwnerPreview?: boolean
  }
}

declare module 'next-auth/jwt' {
  interface JWT {
    id: string
    role: Role
    approvalStatus?: ApprovalStatus | null
    piUid?: string | null
    piUsername?: string | null
    isProfileComplete: boolean
    isActive?: boolean
    sessionId?: string
    isOwnerPreview?: boolean
  }
}

/** Pi Browser embeds apps in a cross-site iframe — default SameSite=Lax cookies are not stored. */
const crossSiteCookiesEnabled = isCrossSiteAuthCookieMode()

function crossSiteAuthCookies(): NextAuthOptions['cookies'] {
  const partitioned = process.env.NEXTAUTH_COOKIE_PARTITIONED !== 'false'
  const opts = {
    sameSite: 'none' as const,
    path: '/',
    secure: true,
    ...(partitioned ? { partitioned: true as const } : {}),
  }
  const httpOnly = { httpOnly: true, ...opts }
  return {
    sessionToken: {
      name: '__Secure-next-auth.session-token',
      options: httpOnly,
    },
    callbackUrl: {
      name: '__Secure-next-auth.callback-url',
      options: httpOnly,
    },
    csrfToken: {
      name: '__Secure-next-auth.csrf-token',
      options: httpOnly,
    },
    pkceCodeVerifier: {
      name: '__Secure-next-auth.pkce.code_verifier',
      options: httpOnly,
    },
    state: {
      name: '__Secure-next-auth.state',
      options: httpOnly,
    },
    nonce: {
      name: '__Secure-next-auth.nonce',
      options: httpOnly,
    },
  }
}

export const authOptions: NextAuthOptions = {
  adapter: PrismaAdapter(prisma) as any,
  session: { strategy: 'jwt', maxAge: SESSION_MAX_AGE_SEC },
  pages: { signIn: '/login', error: '/login', newUser: '/select-role' },
  useSecureCookies: process.env.NODE_ENV === 'production' || crossSiteCookiesEnabled,
  ...(crossSiteCookiesEnabled ? { cookies: crossSiteAuthCookies() } : {}),

  providers: [
    CredentialsProvider({
      id: 'credentials',
      name: 'Email',
      credentials: {
        email: { label: 'Email', type: 'email' },
        password: { label: 'Password', type: 'password' },
      },
      async authorize(credentials) {
        throw new Error('PI_ONLY_AUTH')
      },
    }),

    CredentialsProvider({
      id: 'pi-network',
      name: 'Pi Network',
      credentials: { accessToken: { label: 'Pi Access Token', type: 'text' } },
      async authorize(credentials) {
        if (!credentials?.accessToken) throw new Error('MISSING_PI_TOKEN')
        const piUser = await verifyPiAccessToken(credentials.accessToken)
        if (!piUser) throw new Error('INVALID_PI_TOKEN')
        const { user } = await resolvePiLoginUser(piUser)
        if (!user.isActive) throw new Error('ACCOUNT_DISABLED')
        const isProfileComplete = await getProfileCompleteness(user.id, user.role)
        const approvalStatus = await getApprovalStatus(user.id, user.role)
        const sessionId = await createServerSession(user.id, SESSION_MAX_AGE_SEC)
        return {
          id: user.id,
          email: user.email,
          name: user.piUsername ?? piUser.username,
          role: user.role,
          approvalStatus,
          piUid: user.piUid,
          piUsername: user.piUsername,
          isProfileComplete,
          sessionId,
        }
      },
    }),
  ],

  callbacks: {
    async jwt({ token, user, trigger, session }) {
      if (user) {
        token.id = user.id
        token.role = user.role
        token.approvalStatus = user.approvalStatus
        token.piUid = user.piUid ?? undefined
        token.piUsername = user.piUsername ?? undefined
        token.isProfileComplete = user.isProfileComplete
        token.sessionId = user.sessionId
        token.isActive = true
        token.isOwnerPreview = false
        if (user.email) (token as { email?: string }).email = user.email
      } else if (token.id) {
        token.isActive = await isUserSessionValid(token.id as string, token.sessionId)
      }
      if (trigger === 'update' && session) {
        const previewReq = session as { previewRole?: 'DOCTOR' | 'FACILITY' | 'CLIENT' | 'OWNER' }
        if (previewReq.previewRole && token.id) {
          const ownerUser = await prisma.user.findFirst({
            where: { id: token.id as string, deletedAt: null },
            select: { role: true, isActive: true },
          })
          if (ownerUser?.isActive && ownerUser.role === Role.OWNER) {
            if (previewReq.previewRole === 'DOCTOR') {
              const docProfile = await prisma.doctorProfile.findUnique({
                where: { userId: token.id as string },
                select: { approvalStatus: true },
              })
              token.role = Role.DOCTOR
              token.approvalStatus = docProfile?.approvalStatus ?? ApprovalStatus.APPROVED
              token.isProfileComplete = true
              token.isOwnerPreview = true
            } else if (previewReq.previewRole === 'FACILITY') {
              const facProfile = await prisma.facilityProfile.findUnique({
                where: { userId: token.id as string },
                select: { approvalStatus: true },
              })
              token.role = Role.FACILITY
              token.approvalStatus = facProfile?.approvalStatus ?? ApprovalStatus.APPROVED
              token.isProfileComplete = true
              token.isOwnerPreview = true
            } else if (previewReq.previewRole === 'CLIENT') {
              token.role = Role.CLIENT
              token.approvalStatus = null
              token.isProfileComplete = true
              token.isOwnerPreview = true
            } else if (previewReq.previewRole === 'OWNER') {
              token.role = Role.OWNER
              token.approvalStatus = null
              token.isProfileComplete = true
              token.isOwnerPreview = false
            }
          }
        } else {
          if (session.role) token.role = session.role
          if (session.approvalStatus !== undefined) token.approvalStatus = session.approvalStatus
          if (session.isProfileComplete !== undefined) token.isProfileComplete = session.isProfileComplete
        }
        const profileSession = session as { refreshProfile?: boolean }
        if (profileSession.refreshProfile && token.id) {
          const dbUser = await prisma.user.findFirst({
            where: { id: token.id as string, deletedAt: null },
            select: { email: true, piUid: true, piUsername: true, role: true },
          })
          if (dbUser) {
            token.piUid = dbUser.piUid ?? undefined
            token.piUsername = dbUser.piUsername ?? undefined
            if (dbUser.email) (token as { email?: string }).email = dbUser.email
          }
        }
      }
      return token
    },
    async session({ session, token }) {
      if (token.isActive === false) {
        return { expires: new Date(0).toISOString() } as unknown as typeof session
      }
      session.user.id = token.id
      session.user.role = token.role
      session.user.approvalStatus = token.approvalStatus
      session.user.piUid = token.piUid
      session.user.piUsername = token.piUsername
      session.user.isProfileComplete = token.isProfileComplete
      session.user.isOwnerPreview = Boolean(token.isOwnerPreview)
      if ((token as { email?: string }).email) {
        session.user.email = (token as { email?: string }).email
      }
      return session
    },
  },
}
