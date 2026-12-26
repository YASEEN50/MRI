// src/app/api/payment/pi/approve/route.ts
import { NextRequest } from 'next/server'
import { Role, InstantConsultStatus, AdPlan, PaymentPolicy, AppointmentStatus, PaidAdStatus } from '@prisma/client'
import { canActAsPatient } from '@/lib/client/patient-access'
import { requireAuth } from '@/infrastructure/auth/providers/role-guard'
import { ok, fromAppError, serverError, fail } from '@/lib/api-response'
import { enforcePaymentRateLimit } from '@/lib/enforce-api-rate-limit'
import { findTransactionByPiPaymentId } from '@/lib/payment/complete-payment'
import { prisma } from '@/lib/prisma'
import { piPaymentService } from '@/infrastructure/pi-network/pi-payment.service'
import { splitDoctorPaymentWithConfig, splitPremioPayment } from '@/lib/payment/platform-fee'
import { getPiNetworkApiKey, PI_PAYMENTS_NOT_CONFIGURED_MSG } from '@/lib/pi/pi-api-key'
import { getAdSettings } from '@/lib/ads/settings'
import { computeAdQuote } from '@/lib/ads/pricing'

import { fetchPiPayment, assertPiPaymentOwner, assertPiAmount, assertPiMetadata, PiPaymentVerificationError } from '@/lib/pi/verify-u2a-payment'
import { z } from 'zod'

const ApproveSchema = z.object({
  paymentId:     z.string().min(1),
  purpose:       z.enum(['PREMIO', 'APPOINTMENT', 'INSTANT_CONSULT', 'PAID_AD']),
  amount:        z.number().positive(),
  planType:      z.enum(['MONTHLY', 'YEARLY', 'LIFETIME']).optional(),
  appointmentId: z.string().uuid().optional(),
  instantConsultId: z.string().uuid().optional(),
  adId:          z.string().uuid().optional(),
  adPlan:        z.nativeEnum(AdPlan).optional(),
  paymentType:   z.enum(['FULL', 'DEPOSIT']).optional(),
})

function txNotes(payload: Record<string, unknown>) {
  return JSON.stringify(payload)
}

export async function POST(req: NextRequest) {
  try {
    const limited = await enforcePaymentRateLimit(req)
    if (limited) return limited

    if (!getPiNetworkApiKey()) {
      return fail(PI_PAYMENTS_NOT_CONFIGURED_MSG, { code: 'BAD_REQUEST', status: 400 })
    }

    const auth = await requireAuth()
    if (!auth.success) return fromAppError(auth.error)

    const body = await req.json()
    const parsed = ApproveSchema.safeParse(body)
    if (!parsed.success) return fail('بيانات غير صحيحة', { code: 'BAD_REQUEST', status: 400 })

    const { paymentId, purpose, amount, planType, appointmentId, instantConsultId, adId, adPlan, paymentType } = parsed.data

    // Amount and metadata come from Pi's server, not the browser.
    const piPayment = await fetchPiPayment(paymentId)
    await assertPiPaymentOwner(piPayment, auth.context.userId)
    assertPiAmount(piPayment, amount)
    assertPiMetadata(piPayment, { purpose, planType, appointmentId, instantConsultId, adId, adPlan, paymentType })

    const existing = await findTransactionByPiPaymentId(
      auth.context.userId,
      paymentId,
      ['PENDING', 'COMPLETED'],
    )
    if (existing?.status === 'COMPLETED') {
      return ok({ message: 'تمت معالجة هذا الدفع مسبقاً' })
    }
    if (existing?.status === 'PENDING') {
      assertPiAmount(piPayment, Number(existing.amountTotal))
      await piPaymentService.approvePayment(paymentId)
      return ok({ message: 'تمت الموافقة على الدفع' })
    }

    let transactionType: 'PREMIO_PURCHASE' | 'APPOINTMENT_FEE' | 'DEPOSIT' | 'FINAL_PAYMENT' | 'INSTANT_CONSULT' | 'PAID_AD' = 'PREMIO_PURCHASE'
    let doctorId: string | undefined
    let meta: Record<string, unknown> = { piPaymentId: paymentId, purpose }

    if (purpose === 'PREMIO') {
      if (auth.context.role !== Role.DOCTOR && auth.context.role !== Role.FACILITY) {
        return fail('غير مصرح', { code: 'FORBIDDEN', status: 403 })
      }
      if (!planType) return fail('نوع الخطة مطلوب', { code: 'BAD_REQUEST', status: 400 })

      const settings = await prisma.premioSettings.findFirst()
      if (!settings) return fail('لم يتم تعيين أسعار البريميو', { code: 'BAD_REQUEST', status: 400 })

      const expected =
        planType === 'MONTHLY' ? Number(settings.monthlyPrice) :
        planType === 'YEARLY' ? Number(settings.yearlyPrice) :
        Number(settings.lifetimePrice)

      if (Math.abs(expected - amount) > 0.0001) {
        return fail('مبلغ الدفع لا يطابق سعر الخطة', { code: 'BAD_REQUEST', status: 400 })
      }

      meta.planType = planType
    }

    if (purpose === 'APPOINTMENT') {
      if (!canActAsPatient(auth.context.role)) {
        return fail('غير مصرح', { code: 'FORBIDDEN', status: 403 })
      }
      if (!appointmentId || !paymentType) {
        return fail('بيانات الموعد ناقصة', { code: 'BAD_REQUEST', status: 400 })
      }

      const appointment = await prisma.appointment.findFirst({
        where: { id: appointmentId, clientId: auth.context.userId, deletedAt: null },
        include: { doctor: { select: { id: true, depositPercentage: true, consultationFee: true, paymentPolicy: true } } },
      })
      if (!appointment) return fail('الموعد غير موجود', { code: 'NOT_FOUND', status: 404 })
      if (appointment.isPaid) return fail('تم دفع هذا الموعد مسبقاً', { code: 'BAD_REQUEST', status: 400 })
      if (paymentType === 'DEPOSIT' && appointment.isDepositPaid) {
        return fail('تم دفع العربون مسبقاً', { code: 'BAD_REQUEST', status: 400 })
      }

      const doctorPolicy = appointment.doctor?.paymentPolicy ?? PaymentPolicy.PAY_ON_SERVICE
      if (
        doctorPolicy === PaymentPolicy.PAY_ON_SERVICE &&
        paymentType === 'FULL' &&
        !appointment.isDepositPaid &&
        appointment.status !== AppointmentStatus.COMPLETED
      ) {
        return fail('سياسة «دفع بعد الخدمة» — الدفع متاح بعد إتمام الموعد', { code: 'BAD_REQUEST', status: 400 })
      }

      const fee = Number(appointment.fee ?? appointment.doctor?.consultationFee ?? 0)
      if (fee <= 0) return fail('لم يتم تحديد رسوم الموعد', { code: 'BAD_REQUEST', status: 400 })

      let expected = fee
      if (paymentType === 'DEPOSIT' && appointment.doctor) {
        expected = fee * (Number(appointment.doctor.depositPercentage) / 100)
        transactionType = 'DEPOSIT'
      } else if (paymentType === 'FULL' && appointment.isDepositPaid) {
        expected = fee - Number(appointment.depositAmount ?? 0)
        transactionType = 'FINAL_PAYMENT'
      } else {
        transactionType = 'APPOINTMENT_FEE'
      }

      if (Math.abs(expected - amount) > 0.0001) {
        return fail('مبلغ الدفع لا يطابق رسوم الموعد', { code: 'BAD_REQUEST', status: 400 })
      }

      doctorId = appointment.doctorId ?? undefined
      meta.appointmentId = appointmentId
      meta.paymentType = paymentType
      meta.transactionType = transactionType
    }

    if (purpose === 'INSTANT_CONSULT') {
      if (!canActAsPatient(auth.context.role)) {
        return fail('غير مصرح', { code: 'FORBIDDEN', status: 403 })
      }
      if (!instantConsultId) {
        return fail('معرف الاستشارة الفورية مطلوب', { code: 'BAD_REQUEST', status: 400 })
      }

      const profile = await prisma.clientProfile.findUnique({
        where: { userId: auth.context.userId },
        select: { id: true },
      })
      if (!profile) return fail('ملف المريض غير موجود', { code: 'NOT_FOUND', status: 404 })

      const consult = await prisma.instantConsultRequest.findFirst({
        where: {
          id: instantConsultId,
          clientId: profile.id,
          status: InstantConsultStatus.AWAITING_PAYMENT,
        },
      })
      if (!consult) return fail('طلب الاستشارة غير موجود', { code: 'NOT_FOUND', status: 404 })

      const expected =
        Number(consult.fee) - Number(consult.creditApplied ?? 0)
      if (Math.abs(expected - amount) > 0.0001) {
        return fail('مبلغ الدفع لا يطابق رسوم الاستشارة', { code: 'BAD_REQUEST', status: 400 })
      }

      doctorId = consult.doctorId ?? undefined
      transactionType = 'INSTANT_CONSULT'
      meta.instantConsultId = instantConsultId
      meta.transactionType = transactionType
    }

    if (purpose === 'PAID_AD') {
      if (!adId || !adPlan) {
        return fail('بيانات الإعلان ناقصة', { code: 'BAD_REQUEST', status: 400 })
      }

      const ad = await prisma.paidAdvertisement.findFirst({
        where: {
          id: adId,
          requesterUserId: auth.context.userId,
          status: PaidAdStatus.PENDING_PAYMENT,
        },
      })
      if (!ad) return fail('طلب الإعلان غير موجود أو مدفوع مسبقاً', { code: 'NOT_FOUND', status: 404 })

      const settings = await getAdSettings()
      const expected = computeAdQuote(settings, ad.placement, adPlan, ad.boostTier).pricePi
      if (Math.abs(expected - amount) > 0.0001) {
        return fail('مبلغ الدفع لا يطابق سعر الإعلان', { code: 'BAD_REQUEST', status: 400 })
      }

      transactionType = 'PAID_AD'
      meta.adId = adId
      meta.adPlan = adPlan
    }

    const { platformFee, receiverAmount } =
      purpose === 'APPOINTMENT' || purpose === 'INSTANT_CONSULT'
        ? await splitDoctorPaymentWithConfig(amount)
        : splitPremioPayment(amount)

    await piPaymentService.approvePayment(paymentId)

    await prisma.transaction.create({
      data: {
        userId:         auth.context.userId,
        doctorId,
        appointmentId: purpose === 'APPOINTMENT' ? appointmentId : undefined,
        type:           transactionType,
        status:         'PENDING',
        amountTotal:    amount,
        platformFee,
        receiverAmount,
        piPaymentId:    paymentId,
        notes:          txNotes(meta),
      },
    })

    return ok({ message: 'تمت الموافقة على الدفع' })
  } catch (err) {
    console.error('[POST /api/payment/pi/approve]', err)
    if (err instanceof PiPaymentVerificationError) {
      return fail(err.message, { code: 'BAD_REQUEST', status: 400 })
    }
    return serverError()
  }
}
