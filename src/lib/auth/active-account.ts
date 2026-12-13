import { randomUUID } from 'crypto'
import { prisma } from '@/lib/prisma'

/** Returns whether the account exists and is not suspended. */
export async function isUserAccountActive(userId: string): Promise<boolean> {
  const user = await prisma.user.findFirst({
    where: { id: userId, deletedAt: null },
    select: { isActive: true },
  })
  return user?.isActive ?? false
}

/** Create a revocable server session row for JWT-backed cookies. */
export async function createServerSession(userId: string, maxAgeSec: number): Promise<string> {
  const sessionToken = randomUUID()
  const now = new Date()
  await prisma.session.deleteMany({
    where: { userId, expires: { lte: now } },
  }).catch(() => {})
  await prisma.session.create({
    data: {
      sessionToken,
      userId,
      expires: new Date(now.getTime() + maxAgeSec * 1000),
    },
  })
  return sessionToken
}

/** Revoke a single server session on logout. */
export async function revokeServerSession(sessionToken: string): Promise<void> {
  await prisma.session.deleteMany({ where: { sessionToken } }).catch(() => {})
}

/** Verify user is active AND the JWT session has not been logged out/revoked. */
export async function isUserSessionValid(
  userId: string,
  sessionId?: string,
): Promise<boolean> {
  if (!sessionId) return false
  const [user, session] = await Promise.all([
    prisma.user.findFirst({
      where: { id: userId, deletedAt: null },
      select: { isActive: true },
    }),
    prisma.session.findUnique({
      where: { sessionToken: sessionId },
      select: { userId: true, expires: true },
    }),
  ])
  if (!user?.isActive) return false
  if (!session || session.userId !== userId) return false
  return session.expires > new Date()
}

/** Invalidate all NextAuth database sessions for a user. */
export async function invalidateUserSessions(userId: string): Promise<void> {
  await prisma.session.deleteMany({ where: { userId } }).catch(() => {})
}
