import { NextRequest } from 'next/server'
import { z } from 'zod'
import { requireAdminPermission, ADMIN_PERMISSION_KEYS } from '@/lib/admin/permissions'
import { ok, fromAppError, serverError, fromZodError, fail } from '@/lib/api-response'
import {
  listAdminWithdrawals,
  processWithdrawalByAdmin,
} from '@/lib/payment/doctor-withdrawal'
import { processDueWithdrawals } from '@/lib/payment/auto-withdrawal'

export const maxDuration = 60

const ReviewSchema = z.object({
  id: z.string().uuid(),
  action: z.enum(['start', 'complete', 'reject']),
  txHash: z.string().min(8).max(128).optional(),
  rejectionReason: z.string().min(3).max(500).optional(),
})

export async function GET() {
  try {
    const auth = await requireAdminPermission(ADMIN_PERMISSION_KEYS.canManageWithdrawals)
    if (!auth.success) return fromAppError(auth.error)

    // Opening the panel finishes every open automatic withdrawal first,
    // including ones started by hand under the old manual-txid flow.
    await processDueWithdrawals().catch(() => {})
    const rows = await listAdminWithdrawals()
    return ok(rows)
  } catch (err) {
    console.error('[GET /api/admin/withdrawals]', err)
    return serverError()
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAdminPermission(ADMIN_PERMISSION_KEYS.canManageWithdrawals)
    if (!auth.success) return fromAppError(auth.error)

    const body = await req.json().catch(() => null)
    const parsed = ReviewSchema.safeParse(body)
    if (!parsed.success) return fromZodError(parsed.error)

    if (parsed.data.action === 'reject' && !parsed.data.rejectionReason?.trim()) {
      return fail('سبب الرفض مطلوب', { code: 'BAD_REQUEST', status: 400 })
    }
    if (parsed.data.action === 'complete' && !parsed.data.txHash?.trim()) {
      return fail('txid مطلوب لإتمام التحويل', { code: 'BAD_REQUEST', status: 400 })
    }

    const result = await processWithdrawalByAdmin(
      parsed.data.id,
      auth.context.userId,
      parsed.data.action,
      {
        txHash: parsed.data.txHash,
        rejectionReason: parsed.data.rejectionReason,
      },
    )

    if (!result.ok) return fail(result.message, { code: 'BAD_REQUEST', status: 400 })

    return ok({
      status: result.status,
      toAddress: result.toAddress,
      piPaymentId: result.piPaymentId,
    })
  } catch (err) {
    console.error('[POST /api/admin/withdrawals]', err)
    return serverError(undefined, err)
  }
}
