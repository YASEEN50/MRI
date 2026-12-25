import { NextRequest } from 'next/server'
import { requireAuth } from '@/infrastructure/auth/providers/role-guard'
import { ok, fail, fromAppError, serverError } from '@/lib/api-response'
import { verifyPiAccessToken } from '@/lib/pi/verify-access-token'
import { prisma } from '@/lib/prisma'
import { z } from 'zod'

const Schema = z.object({ accessToken: z.string().min(1) })

/**
 * Refresh the stored Pi wallet address after a wallet_address-scope
 * authenticate (e.g. before a U2A payment). Only updates when the verified
 * Pi uid matches the signed-in account, so it can never rebind identity.
 * A2U payouts need the recipient's wallet_address grant; without it Pi
 * fails creation with 401 missing_scope.
 */
export async function POST(req: NextRequest) {
  try {
    const auth = await requireAuth()
    if (!auth.success) return fromAppError(auth.error)

    const body = await req.json()
    const parsed = Schema.safeParse(body)
    if (!parsed.success) return fail('رمز Pi غير صالح', { code: 'INVALID_TOKEN', status: 400 })

    const piUser = await verifyPiAccessToken(parsed.data.accessToken)
    if (!piUser) return fail('فشل التحقق من حساب Pi Network', { code: 'PI_VERIFICATION_FAILED', status: 400 })

    const user = await prisma.user.findFirst({
      where: { id: auth.context.userId, deletedAt: null },
      select: { id: true, piUid: true, piWalletAddress: true },
    })
    if (!user || !user.piUid || user.piUid !== piUser.uid) {
      return ok({ updated: false, reason: 'PI_UID_MISMATCH' })
    }
    if (!piUser.walletAddress) {
      return ok({ updated: false, reason: 'WALLET_SCOPE_NOT_GRANTED' })
    }
    if (user.piWalletAddress !== piUser.walletAddress) {
      await prisma.user.update({
        where: { id: user.id },
        data: { piWalletAddress: piUser.walletAddress, updatedAt: new Date() },
      })
    }
    return ok({ updated: true })
  } catch (err) {
    console.error('[POST /api/auth/pi-wallet-refresh]', err)
    return serverError()
  }
}
