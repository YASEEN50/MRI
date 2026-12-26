import { NextRequest } from 'next/server'
import { requireAuth } from '@/infrastructure/auth/providers/role-guard'
import { ok, serverError, badRequest, unauthorized, serviceUnavailable, fail } from '@/lib/api-response'
import { enforcePaymentRateLimit } from '@/lib/enforce-api-rate-limit'
import { parsePiPaymentDto } from '@/lib/pi/pi-payment-dto'
import { processIncompletePiPayment } from '@/lib/pi/process-incomplete-payment'
import { getPiNetworkApiKey, PI_PAYMENTS_NOT_CONFIGURED_MSG } from '@/lib/pi/pi-api-key'
import { resolveIncompletePaymentActor } from '@/lib/pi/incomplete-payment-auth'
import { fetchPiPayment, assertPiPaymentOwner, PiPaymentVerificationError } from '@/lib/pi/verify-u2a-payment'
import { z } from 'zod'

const IncompleteSchema = z.object({
  payment: z.unknown(),
  accessToken: z.string().optional(),
})

export async function POST(req: NextRequest) {
  try {
    const limited = await enforcePaymentRateLimit(req)
    if (limited) return limited

    if (!getPiNetworkApiKey()) {
      return serviceUnavailable(PI_PAYMENTS_NOT_CONFIGURED_MSG)
    }

    const body = await req.json()
    const parsed = IncompleteSchema.safeParse(body)
    if (!parsed.success) return badRequest('بيانات غير صحيحة')

    const claimed = parsePiPaymentDto(parsed.data.payment)
    if (!claimed) return badRequest('بيانات الدفع غير صحيحة')
    // Only the identifier is taken from the browser; the payment itself comes from Pi.
    const payment = await fetchPiPayment(claimed.identifier)

    const sessionAuth = await requireAuth()
    const actor = await resolveIncompletePaymentActor(
      payment,
      sessionAuth.success ? sessionAuth : null,
      parsed.data.accessToken,
    )

    if (!actor) {
      return unauthorized('يجب تسجيل الدخول لإكمال الدفع المعلق')
    }
    if (payment.status.cancelled || payment.status.user_cancelled) {
      return ok({ message: 'الدفع ملغى' })
    }
    await assertPiPaymentOwner(payment, actor.userId)

    const result = await processIncompletePiPayment(
      actor.userId,
      actor.role,
      payment,
    )

    return ok({ message: result.message })
  } catch (err) {
    console.error('[POST /api/payment/pi/incomplete]', err)
    if (err instanceof PiPaymentVerificationError) return badRequest(err.message)
    const message = err instanceof Error ? err.message : 'فشل إكمال الدفع المعلق'
    return fail(message, { code: 'PAYMENT_FAILED', status: 502 })
  }
}
