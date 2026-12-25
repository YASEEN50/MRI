// src/lib/payment/platform-fee.ts
// عمولة المنصة 5% تُخصم تلقائياً من مستحقات الطبيب

import { prisma } from '@/lib/prisma'
import { DEFAULT_PLATFORM_FEE_RATE, getPlatformConfig } from '@/lib/payment/platform-config'

/** نسبة عمولة المنصة من مدفوعات الطبيب */
export const PLATFORM_FEE_RATE = DEFAULT_PLATFORM_FEE_RATE

function roundPi(n: number): number {
  return Math.round(n * 10000) / 10000
}

function parseNotes(notes: string | null): Record<string, unknown> {
  try {
    return JSON.parse(notes ?? '{}') as Record<string, unknown>
  } catch {
    return {}
  }
}

function txNotes(payload: Record<string, unknown>) {
  return JSON.stringify(payload)
}

/** تقسيم مبلغ موعد/استشارة: 5% للمنصة، 95% للطبيب */
export function splitDoctorPayment(amount: number, feeRate = PLATFORM_FEE_RATE) {
  const rate = Number.isFinite(feeRate) ? Math.min(0.3, Math.max(0, feeRate)) : PLATFORM_FEE_RATE
  const platformFee = roundPi(amount * rate)
  const receiverAmount = roundPi(amount - platformFee)
  return { platformFee, receiverAmount }
}

export async function splitDoctorPaymentWithConfig(amount: number) {
  const cfg = await getPlatformConfig()
  return splitDoctorPayment(amount, cfg.platformFeeRate)
}

/** اشتراك البريميو — كامل المبلغ للمنصة */
export function splitPremioPayment(amount: number) {
  return { platformFee: roundPi(amount), receiverAmount: 0 }
}

/**
 * بعد اكتمال الدفع: إضافة حصة الطبيب (95%) لرصيده وإشعاره.
 * عمولة 5% تبقى مسجّلة في المعاملة لحساب المنصة.
 */
export async function settleDoctorPayment(transaction: {
  id: string
  doctorId: string | null
  receiverAmount: { toString(): string } | number
  platformFee: { toString(): string } | number
  amountTotal: { toString(): string } | number
}, options: { holdUntilAppointmentCompleted?: boolean } = {}): Promise<void> {
  if (!transaction.doctorId) return

  const receiver = Number(transaction.receiverAmount)
  const fee = Number(transaction.platformFee)
  const total = Number(transaction.amountTotal)

  if (receiver <= 0) return

  const row = await prisma.transaction.findUnique({
    where: { id: transaction.id },
    select: { notes: true },
  })
  const meta = parseNotes(row?.notes ?? null)
  if (meta.doctorSettled === true) return

  const hold = options.holdUntilAppointmentCompleted === true
  const doctor = await prisma.doctorProfile.update({
    where: { id: transaction.doctorId },
    data: hold
      ? { piPendingBalance: { increment: receiver } }
      : { piBalance: { increment: receiver } },
    select: { userId: true, piBalance: true },
  })

  await prisma.transaction.update({
    where: { id: transaction.id },
    data: { notes: txNotes({ ...meta, doctorSettled: true, ...(hold ? { doctorHeld: true } : {}) }) },
  })

  await prisma.notification.create({
    data: {
      userId: doctor.userId,
      title: '💰 مستحقات جديدة',
      body:  hold ? `حُجزت حصتك ${receiver.toFixed(4)} π في رصيدك المعلّق وتُحرَّر بعد إكمال الموعد. عمولة المنصة ${fee.toFixed(4)} π من ${total.toFixed(4)} π.` : `أُضيف ${receiver.toFixed(4)} π لرصيدك. خُصمت عمولة المنصة (${total > 0 ? Math.round((fee / total) * 1000) / 10 : Math.round(PLATFORM_FEE_RATE * 100)}%): ${fee.toFixed(4)} π من ${total.toFixed(4)} π.`,
      type:  'DOCTOR_PAYMENT_SETTLED',
      data:  {
        transactionId:  transaction.id,
        receiverAmount: receiver,
        platformFee:    fee,
        amountTotal:    total,
      },
    },
  })
}

/**
 * On appointment completion: move held doctor shares to withdrawable
 * piBalance. Idempotent via doctorReleased flag; platform fee was split
 * at payment and is only recognised now.
 */
export async function releaseAppointmentDoctorShares(appointmentId: string): Promise<number> {
  const candidates = await prisma.transaction.findMany({
    where: { status: 'COMPLETED', doctorId: { not: null }, notes: { contains: appointmentId } },
    select: { id: true, doctorId: true, receiverAmount: true, notes: true },
    take: 20,
  })
  let released = 0
  for (const tx of candidates) {
    const meta = parseNotes(tx.notes)
    if (meta.appointmentId !== appointmentId || meta.doctorHeld !== true || meta.doctorReleased === true) continue
    const amount = Number(tx.receiverAmount)
    if (!tx.doctorId || amount <= 0) continue
    await prisma.$transaction(async (db) => {
      const doctor = await db.doctorProfile.findUnique({
        where: { id: tx.doctorId! },
        select: { piPendingBalance: true, userId: true },
      })
      const move = Math.min(amount, Math.max(0, Number(doctor?.piPendingBalance ?? 0)))
      if (move > 0.0001) {
        await db.doctorProfile.update({
          where: { id: tx.doctorId! },
          data: { piPendingBalance: { decrement: move }, piBalance: { increment: move } },
        })
      }
      await db.transaction.update({
        where: { id: tx.id },
        data: { notes: txNotes({ ...meta, doctorReleased: true, releasedAmount: move }) },
      })
      if (doctor && move > 0.0001) {
        await db.notification.create({
          data: {
            userId: doctor.userId,
            title: '💰 حُرّرت مستحقاتك',
            body: `اكتمل الموعد وحُرّرت حصتك ${move.toFixed(4)} π إلى رصيدك القابل للسحب.`,
            type: 'DOCTOR_PAYMENT_SETTLED',
            data: { transactionId: tx.id, receiverAmount: move, appointmentId },
          },
        })
      }
      released += move
    })
  }
  return released
}
