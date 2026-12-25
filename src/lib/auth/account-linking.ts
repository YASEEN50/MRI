import { prisma } from '@/lib/prisma'
import type { User, Role } from '@prisma/client'

export interface VerifiedPiUser {
  uid: string
  username: string
  /** From verified /v2/me only; present when wallet_address scope granted. */
  walletAddress?: string
}

/** Identity fields to persist; wallet address only when Pi returned one. */
function piIdentityData(piUser: VerifiedPiUser) {
  return {
    piUid: piUser.uid,
    piUsername: piUser.username,
    ...(piUser.walletAddress ? { piWalletAddress: piUser.walletAddress } : {}),
  }
}

export type ResolvePiLoginResult = {
  user: User
  isNewUser: boolean
}

function parseEnvCsv(raw: string | undefined): string[] {
  if (!raw) return []
  return raw
    .split(',')
    .map((v) => v.trim())
    .filter(Boolean)
}

/** Match server-configured Owner Pi UID or username (verified via Pi API). */
function isConfiguredOwnerPi(piUser: VerifiedPiUser): boolean {
  const uids = parseEnvCsv(process.env.OWNER_PI_UID)
  if (uids.includes(piUser.uid)) return true
  const normalized = piUser.username.replace(/^@/, '').toLowerCase()
  const usernames = parseEnvCsv(process.env.OWNER_PI_USERNAME).map((u) =>
    u.replace(/^@/, '').toLowerCase(),
  )
  return normalized.length > 0 && usernames.includes(normalized)
}

async function clearUsernameConflict(username: string, excludeUserId?: string) {
  const conflict = await prisma.user.findFirst({
    where: {
      piUsername: username,
      deletedAt: null,
      ...(excludeUserId ? { id: { not: excludeUserId } } : {}),
    },
    select: { id: true },
  })
  if (conflict) {
    await prisma.user.update({
      where: { id: conflict.id },
      data: { piUsername: null },
    })
  }
}

/** Find or create user on Pi login; promotes/links configured OWNER_PI_* account. */
export async function resolvePiLoginUser(
  piUser: VerifiedPiUser,
  options?: { roleOnCreate?: Role },
): Promise<ResolvePiLoginResult> {
  const ownerMatch = isConfiguredOwnerPi(piUser)
  const existing = await prisma.user.findFirst({
    where: { piUid: piUser.uid, deletedAt: null },
  })

  if (existing) {
    if (ownerMatch && existing.role !== 'OWNER') {
      const seededOwner = await prisma.user.findFirst({
        where: { role: 'OWNER', piUid: null, deletedAt: null },
      })
      if (seededOwner && !existing.email) {
        await mergePiOnlyAccountInto(seededOwner.id, existing.id)
        await clearUsernameConflict(piUser.username, seededOwner.id)
        const linkedOwner = await prisma.user.update({
          where: { id: seededOwner.id },
          data: {
            ...piIdentityData(piUser),
            isActive: true,
            updatedAt: new Date(),
          },
        })
        return { user: linkedOwner, isNewUser: false }
      }
      await clearUsernameConflict(piUser.username, existing.id)
      const promoted = await prisma.user.update({
        where: { id: existing.id },
        data: {
          role: 'OWNER',
          isActive: true,
          piUsername: piUser.username,
          updatedAt: new Date(),
        },
      })
      return { user: promoted, isNewUser: false }
    }

    if (existing.piUsername !== piUser.username) {
      await clearUsernameConflict(piUser.username, existing.id)
    }
    const walletChanged =
      !!piUser.walletAddress && existing.piWalletAddress !== piUser.walletAddress
    const user =
      existing.piUsername !== piUser.username || walletChanged
        ? await prisma.user.update({
            where: { id: existing.id },
            data: {
              piUsername: piUser.username,
              ...(piUser.walletAddress
                ? { piWalletAddress: piUser.walletAddress }
                : {}),
              updatedAt: new Date(),
            },
          })
        : existing
    return { user, isNewUser: false }
  }

  if (ownerMatch) {
    const seededOwner = await prisma.user.findFirst({
      where: { role: 'OWNER', piUid: null, deletedAt: null },
    })
    if (seededOwner) {
      await clearUsernameConflict(piUser.username, seededOwner.id)
      const linkedOwner = await prisma.user.update({
        where: { id: seededOwner.id },
        data: {
          ...piIdentityData(piUser),
          isActive: true,
          updatedAt: new Date(),
        },
      })
      return { user: linkedOwner, isNewUser: false }
    }

    await clearUsernameConflict(piUser.username)
    const ownerUser = await prisma.user.create({
      data: {
        ...piIdentityData(piUser),
        role: 'OWNER',
        isActive: true,
      },
    })
    return { user: ownerUser, isNewUser: true }
  }

  const user = await prisma.user.create({
    data: {
      ...piIdentityData(piUser),
      role: options?.roleOnCreate ?? 'CLIENT',
      isActive: true,
    },
  })

  return { user, isNewUser: true }
}

/** Attach Pi identity to an existing account; merge orphan Pi-only account if needed. */
export async function linkPiToUser(
  targetUserId: string,
  piUser: VerifiedPiUser,
): Promise<User> {
  const target = await prisma.user.findFirst({
    where: { id: targetUserId, deletedAt: null },
  })
  if (!target) throw new Error('USER_NOT_FOUND')
  if (target.piUid) {
    if (target.piUid === piUser.uid) {
      const walletChanged =
        !!piUser.walletAddress && target.piWalletAddress !== piUser.walletAddress
      return target.piUsername === piUser.username && !walletChanged
        ? target
        : prisma.user.update({
            where: { id: target.id },
            data: {
              piUsername: piUser.username,
              ...(piUser.walletAddress
                ? { piWalletAddress: piUser.walletAddress }
                : {}),
            },
          })
    }
    throw new Error('PI_ALREADY_LINKED')
  }

  const piOwner = await prisma.user.findFirst({
    where: { piUid: piUser.uid, deletedAt: null },
  })

  if (piOwner && piOwner.id === targetUserId) {
    return piOwner
  }

  if (piOwner?.email) {
    throw new Error('PI_USED_BY_OTHER')
  }

  if (piOwner && !piOwner.email) {
    await mergePiOnlyAccountInto(targetUserId, piOwner.id)
  }

  const conflictUsername = await prisma.user.findFirst({
    where: {
      piUsername: piUser.username,
      deletedAt: null,
      id: { not: targetUserId },
    },
  })
  if (conflictUsername) {
    await prisma.user.update({
      where: { id: conflictUsername.id },
      data: { piUsername: null },
    })
  }

  return prisma.user.update({
    where: { id: targetUserId },
    data: {
      ...piIdentityData(piUser),
      updatedAt: new Date(),
    },
  })
}

async function mergePiOnlyAccountInto(keepUserId: string, mergeUserId: string): Promise<void> {
  if (keepUserId === mergeUserId) return

  const [keep, merge] = await Promise.all([
    prisma.user.findUnique({
      where: { id: keepUserId },
      include: {
        clientProfile: true,
        doctorProfile: true,
        facilityProfile: true,
      },
    }),
    prisma.user.findUnique({
      where: { id: mergeUserId },
      include: {
        clientProfile: true,
        doctorProfile: true,
        facilityProfile: true,
      },
    }),
  ])

  if (!keep || !merge || merge.email) return

  await prisma.$transaction(async (tx) => {
    if (merge.clientProfile && !keep.clientProfile) {
      await tx.clientProfile.update({
        where: { id: merge.clientProfile.id },
        data: { userId: keepUserId },
      })
    }
    if (merge.doctorProfile && !keep.doctorProfile) {
      await tx.doctorProfile.update({
        where: { id: merge.doctorProfile.id },
        data: { userId: keepUserId },
      })
    }
    if (merge.facilityProfile && !keep.facilityProfile) {
      await tx.facilityProfile.update({
        where: { id: merge.facilityProfile.id },
        data: { userId: keepUserId },
      })
    }

    await tx.appointment.updateMany({
      where: { clientId: mergeUserId },
      data: { clientId: keepUserId },
    })
    await tx.notification.updateMany({
      where: { userId: mergeUserId },
      data: { userId: keepUserId },
    })
    await tx.premio.updateMany({
      where: { userId: mergeUserId },
      data: { userId: keepUserId },
    })
    await tx.transaction.updateMany({
      where: { userId: mergeUserId },
      data: { userId: keepUserId },
    })
    await tx.review.updateMany({
      where: { clientId: mergeUserId },
      data: { clientId: keepUserId },
    })

    await tx.user.update({
      where: { id: mergeUserId },
      data: {
        piUid: null,
        piUsername: null,
        deletedAt: new Date(),
        isActive: false,
      },
    })
  })
}

export async function linkEmailToUser(
  userId: string,
  email: string,
  passwordHash: string,
): Promise<User> {
  const user = await prisma.user.findFirst({ where: { id: userId, deletedAt: null } })
  if (!user) throw new Error('USER_NOT_FOUND')
  if (user.email) throw new Error('EMAIL_ALREADY_SET')

  const taken = await prisma.user.findFirst({
    where: { email, deletedAt: null, id: { not: userId } },
  })
  if (taken) throw new Error('EMAIL_TAKEN')

  return prisma.user.update({
    where: { id: userId },
    data: {
      email,
      passwordHash,
      emailVerified: null,
      updatedAt: new Date(),
    },
  })
}
