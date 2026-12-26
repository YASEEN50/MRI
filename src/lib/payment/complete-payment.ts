import { PremioType } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import {
  fulfillAppointmentPayment,
  fulfillInstantConsultPayment,
  fulfillPremioPurchase,
} from '@/lib/payment/fulfill'
import { fulfillPaidAdPayment } from '@/lib/payment/fulfill-paid-ad'
import { settleDoctorPayment } from '@/lib/payment/platform-fee'

type PaymentMeta = {
  piPaymentId?: string
  purpose?: string
  planType?: PremioType
  appointmentId?: string
  paymentType?: 'FULL' | 'DEPOSIT'
  transactionType?: 'APPOINTMENT_FEE' | 'DEPOSIT' | 'FINAL_PAYMENT' | 'INSTANT_CONSULT'
  instantConsultId?: string
  adId?: string
}

function parseMeta(notes: string | null): PaymentMeta {
  try {
    return JSON.parse(notes ?? '{}') as PaymentMeta
  } catch {
    return {}
  }
}

/** Find a user transaction matching an exact Pi payment identifier inside JSON notes. */
export async function findTransactionByPiPaymentId(
  userId: string,
  paymentId: string,
  statuses?: Array<'PENDING' | 'COMPLETED' | 'FAILED' | 'REFUNDED'>,
) {
  const byColumn = await prisma.transaction.findFirst({
    where: {
      userId,
      piPaymentId: paymentId,
      ...(statuses ? { status: { in: statuses } } : {}),
    },
    orderBy: { createdAt: 'desc' },
  })
  if (byColumn) return byColumn
  const candidates = await prisma.transaction.findMany({
    where: {
      userId,
      notes: { contains: paymentId },
      ...(statuses ? { status: { in: statuses } } : {}),
    },
    orderBy: { createdAt: 'desc' },
    take: 10,
  })
  return candidates.find((tx) => parseMeta(tx.notes).piPaymentId === paymentId) ?? null
}

/** Atomically claim PENDING -> COMPLETED before fulfilling order to prevent double execution. */
export async function finalizeCompletedPiPayment(params: {
  userId: string
  transaction: {
    id: string
    doctorId: string | null
    amountTotal: { toString(): string } | number
    platformFee: { toString(): string } | number
    receiverAmount: { toString(): string } | number
    notes: string | null
  }
  txHash: string
  piPaymentId: string
}): Promise<{ message: string; extra?: Record<string, unknown> }> {
  const { userId, transaction, txHash, piPaymentId } = params
  const meta = parseMeta(transaction.notes)

  const claimed = await prisma.transaction.updateMany({
    where: { id: transaction.id, status: 'PENDING' },
    data: { status: 'COMPLETED', txHash, piPaymentId },
  })
  if (claimed.count === 0) {
    return {
      message: 'تم إتمام الدفع مسبقاً',
      extra: { alreadyCompleted: true, txHash },
    }
  }

  try {
    if (meta.purpose === 'PREMIO' && meta.planType) {
      const premio = await fulfillPremioPurchase(
        userId,
        meta.planType,
        Number(transaction.amountTotal),
        txHash,
        transaction.id,
      )
      return {
        message: 'تم الدفع وتفعيل البريميو بنجاح 💎',
        extra: { premioId: premio.id, txHash },
      }
    }

    if (meta.purpose === 'APPOINTMENT' && meta.appointmentId && meta.paymentType) {
      const txType = meta.transactionType ?? 'APPOINTMENT_FEE'
      if (txType === 'INSTANT_CONSULT') {
        throw new Error('نوع الدفع غير معروف')
      }
      await fulfillAppointmentPayment(
        meta.appointmentId,
        meta.paymentType,
        txType,
        userId,
        Number(transaction.amountTotal),
        transaction.id,
        Number(transaction.platformFee),
        Number(transaction.receiverAmount),
      )
      if (transaction.doctorId) {
        await settleDoctorPayment(transaction, { holdUntilAppointmentCompleted: true })
      }
      return {
        message: 'تم الدفع بنجاح',
        extra: { appointmentId: meta.appointmentId, txHash },
      }
    }

    if (meta.purpose === 'INSTANT_CONSULT' && meta.instantConsultId) {
      await fulfillInstantConsultPayment(
        meta.instantConsultId,
        userId,
        Number(transaction.amountTotal),
        transaction.id,
      )
      return {
        message: 'تم الدفع — بانتظار قبول الطبيب',
        extra: { instantConsultId: meta.instantConsultId, txHash },
      }
    }

    if (meta.purpose === 'PAID_AD' && meta.adId) {
      await fulfillPaidAdPayment(
        meta.adId,
        userId,
        Number(transaction.amountTotal),
        txHash,
        piPaymentId,
        transaction.id,
      )
      return {
        message: 'تم الدفع — بانتظار مراجعة الإعلان',
        extra: { adId: meta.adId, txHash },
      }
    }

    throw new Error('نوع الدفع غير معروف')
  } catch (err) {
    await prisma.transaction.update({
      where: { id: transaction.id },
      data: { status: 'PENDING', txHash: null },
    }).catch(() => {})
    throw err
  }
}
