import { NextRequest } from 'next/server'
import { Role } from '@prisma/client'
import { z } from 'zod'
import { requireAuth } from '@/infrastructure/auth/providers/role-guard'
import { ok, fromAppError, serverError, fromZodError, fail } from '@/lib/api-response'
import {
  listDoctorWithdrawals,
  requestDoctorWithdrawal,
} from '@/lib/payment/doctor-withdrawal'
import { isAutoWithdrawalEnabled, processAutoWithdrawal, processDueWithdrawals } from '@/lib/payment/auto-withdrawal'

export const maxDuration = 60

const CreateSchema = z.object({
  amount: z.number().positive(),
})

export async function GET() {
  try {
    const auth = await requireAuth({ roles: [Role.DOCTOR] })
    if (!auth.success) return fromAppError(auth.error)

    // Opening the page also finishes any of this doctor's open automatic
    // withdrawals, so nothing waits for the daily cron or a manual txid.
    await processDueWithdrawals(5, auth.context.userId).catch(() => {})
    const data = await listDoctorWithdrawals(auth.context.userId)
    return ok(data)
  } catch (err) {
    console.error('[GET /api/doctor/withdrawals]', err)
    return serverError()
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAuth({ roles: [Role.DOCTOR] })
    if (!auth.success) return fromAppError(auth.error)

    const body = await req.json()
    const parsed = CreateSchema.safeParse(body)
    if (!parsed.success) return fromZodError(parsed.error)

    const result = await requestDoctorWithdrawal(auth.context.userId, parsed.data.amount)
    if (!result.ok) return fail(result.message, { code: 'BAD_REQUEST', status: 400 })

    if (!isAutoWithdrawalEnabled()) {
      return ok({ id: result.id, message: 'تم إرسال طلب السحب — بانتظار موافقة الإدارة' })
    }
    // The request is saved and the balance already deducted; any failure
    // here leaves it pending for the automatic retry sweep.
    const outcome = await processAutoWithdrawal(result.id).catch(() => 'pending' as const)
    const message =
      outcome === 'completed'
        ? 'تم تحويل المبلغ إلى محفظتك'
        : outcome === 'refunded'
          ? 'تعذر السحب وأُعيد المبلغ إلى رصيدك'
          : 'طلبك قيد التنفيذ وسيكتمل تلقائياً'
    return ok({ id: result.id, message })
  } catch (err) {
    console.error('[POST /api/doctor/withdrawals]', err)
    return serverError()
  }
}
