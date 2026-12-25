import { NextRequest } from 'next/server'
import { z } from 'zod'
import { requireAdminPermission, ADMIN_PERMISSION_KEYS } from '@/lib/admin/permissions'
import { ok, fromAppError, serverError, fromZodError, fail } from '@/lib/api-response'
import {
  autoCompletePendingPatientRefunds,
  completePatientRefundByAdmin,
  listPendingPatientRefunds,
} from '@/lib/payment/instant-consult-escrow'
import { isAutoA2UConfigured } from '@/lib/pi/a2u-payout'

const CompleteSchema = z
  .object({
    // 'auto' completes one row on-chain with the app-wallet seed (no
    // owner txid); 'auto-all' sweeps the whole pending queue; 'complete'
    // is the manual txid fallback.
    action: z.enum(['auto', 'auto-all', 'complete']).default('complete'),
    transactionId: z.string().uuid().optional(),
    txHash: z.string().min(8).max(128).optional().default(''),
  })
  .refine((v) => v.action === 'auto-all' || !!v.transactionId, {
    message: 'transactionId مطلوب',
  })

export async function GET() {
  try {
    const auth = await requireAdminPermission(ADMIN_PERMISSION_KEYS.canManageWithdrawals)
    if (!auth.success) return fromAppError(auth.error)

    const rows = await listPendingPatientRefunds()
    return ok({ rows, autoConfigured: isAutoA2UConfigured() })
  } catch (err) {
    console.error('[GET /api/admin/patient-refunds]', err)
    return serverError()
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAdminPermission(ADMIN_PERMISSION_KEYS.canManageWithdrawals)
    if (!auth.success) return fromAppError(auth.error)

    const body = await req.json()
    const parsed = CompleteSchema.safeParse(body)
    if (!parsed.success) return fromZodError(parsed.error)

    if (parsed.data.action === 'auto-all') {
      const sweep = await autoCompletePendingPatientRefunds()
      return ok(sweep)
    }

    const result = await completePatientRefundByAdmin(
      parsed.data.transactionId!,
      parsed.data.action === 'auto' ? '' : parsed.data.txHash,
    )
    if (!result.ok) return fail(result.message, { code: 'BAD_REQUEST', status: 400 })

    return ok({ completed: true })
  } catch (err) {
    console.error('[POST /api/admin/patient-refunds]', err)
    return serverError()
  }
}
