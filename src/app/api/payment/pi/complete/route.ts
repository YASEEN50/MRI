import { NextRequest } from 'next/server'
import { ok, fromAppError, serverError, badRequest, notFound, serviceUnavailable, fail } from '@/lib/api-response'
import { enforcePaymentRateLimit } from '@/lib/enforce-api-rate-limit'
import { requireAuth } from '@/infrastructure/auth/providers/role-guard'
import { prisma } from '@/lib/prisma'
import { piPaymentService } from '@/infrastructure/pi-network/pi-payment.service'
import { finalizeCompletedPiPayment, findTransactionByPiPaymentId } from '@/lib/payment/complete-payment'
import { getPiNetworkApiKey, PI_PAYMENTS_NOT_CONFIGURED_MSG } from '@/lib/pi/pi-api-key'
import { fetchPiPayment, assertPiPaymentOwner, assertPiAmount, assertPiTxid, PiPaymentVerificationError } from '@/lib/pi/verify-u2a-payment'
import { z } from 'zod'

const CompleteSchema = z.object({
  paymentId: z.string().min(1),
  txid: z.string().min(1),
})

export async function POST(req: NextRequest) {
  try {
    const limited = await enforcePaymentRateLimit(req)
    if (limited) return limited

    if (!getPiNetworkApiKey()) {
      return serviceUnavailable(PI_PAYMENTS_NOT_CONFIGURED_MSG)
    }

    const auth = await requireAuth()
    if (!auth.success) return fromAppError(auth.error)

    const body = await req.json()
    const parsed = CompleteSchema.safeParse(body)
    if (!parsed.success) return badRequest('بيانات غير صحيحة')

    const { paymentId, txid } = parsed.data

    const transaction = await findTransactionByPiPaymentId(
      auth.context.userId,
      paymentId,
    )

    if (!transaction) {
      return notFound('لم يُعثر على عملية الدفع. أعد المحاولة.')
    }

    if (transaction.status === 'COMPLETED') {
      return ok({ message: 'تم إتمام الدفع مسبقاً', transactionId: transaction.id })
    }

    const piPayment = await fetchPiPayment(paymentId)
    await assertPiPaymentOwner(piPayment, auth.context.userId)
    assertPiAmount(piPayment, Number(transaction.amountTotal))
    assertPiTxid(piPayment, txid)
    await piPaymentService.completePayment(paymentId, txid)

    const result = await finalizeCompletedPiPayment({
      userId: auth.context.userId,
      transaction,
      txHash: txid,
      piPaymentId: paymentId,
    })

    return ok({ message: result.message, transactionId: transaction.id, ...result.extra })
  } catch (err) {
    console.error('[POST /api/payment/pi/complete]', err)
    if (err instanceof PiPaymentVerificationError) return badRequest(err.message)
    return fail('فشل إتمام الدفع عبر Pi Network', { code: 'PAYMENT_FAILED', status: 502 })
  }
}
