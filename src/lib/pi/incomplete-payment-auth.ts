import { Role } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { verifyPiAccessToken } from '@/lib/pi/verify-access-token'
import type { PiPaymentDto } from '@/lib/pi/pi-payment-dto'
import type { AuthSuccess } from '@/infrastructure/auth/providers/role-guard'

export interface IncompletePaymentActor {
  userId: string
  role: Role
}

/** Session or verified Pi access token only. Never trust payment.user_uid from the request body. */
export async function resolveIncompletePaymentActor(
  payment: PiPaymentDto,
  sessionAuth: AuthSuccess | null,
  accessToken?: string,
): Promise<IncompletePaymentActor | null> {
  if (sessionAuth) {
    return { userId: sessionAuth.context.userId, role: sessionAuth.context.role }
  }

  if (accessToken?.trim()) {
    const piUser = await verifyPiAccessToken(accessToken)
    if (piUser) {
      const user = await prisma.user.findFirst({
        where: { piUid: piUser.uid, deletedAt: null },
        select: { id: true, role: true },
      })
      if (user) return { userId: user.id, role: user.role }
    }
  }

  void payment
  return null
}
