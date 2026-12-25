import { NextRequest } from 'next/server'
import { requireAdminPermission, ADMIN_PERMISSION_KEYS } from '@/lib/admin/permissions'
import { ok, fromAppError, serverError, fail } from '@/lib/api-response'
import {
  autoCompletePendingPatientRefunds,
  completePatientRefundByAdmin,
  listPendingPatientRefunds,
} from '@/lib/payment/instant-consult-escrow'
import {
  PatientRefundCompleteSchema,
  patientRefundValidationMessage,
} from '@/lib/payment/patient-refund-request'
import { isAutoA2UConfigured } from '@/lib/pi/a2u-payout'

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
    const parsed = PatientRefundCompleteSchema.safeParse(body)
    if (!parsed.success) {
      return fail(patientRefundValidationMessage(parsed.error), {
        code: 'VALIDATION_ERROR',
        status: 400,
      })
    }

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
