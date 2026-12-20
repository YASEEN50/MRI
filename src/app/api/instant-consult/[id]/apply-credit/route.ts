import { requirePatientAuth } from '@/infrastructure/auth/providers/role-guard'
import { ok, fromAppError, serverError, fail } from '@/lib/api-response'
import { applyCreditToInstantConsult } from '@/lib/payment/client-credit'
import { Role } from '@prisma/client'

export async function POST(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const auth = await requirePatientAuth()
    if (!auth.success) return fromAppError(auth.error)

    const { id } = await params
    const result = await applyCreditToInstantConsult(id, auth.context.userId)
    if (!result.ok) return fail(result.message, { code: 'BAD_REQUEST', status: 400 })

    return ok({
      creditUsed: result.creditUsed,
      piRemaining: result.piRemaining,
      fullyPaid: result.fullyPaid,
    })
  } catch (err) {
    console.error('[POST /api/instant-consult/[id]/apply-credit]', err)
    return serverError()
  }
}
