'use client'
// src/lib/pi/pi-payment-client.ts — Premio U2A via Pi.createPayment

import { getApiError, isApiSuccess } from '@/lib/api-client'
import { initPiSdk, isPiBrowserReady } from '@/lib/pi/pi-auth-client'
import { PI_AUTH_SCOPES, PREMIO_PRODUCT } from '@/lib/pi/pi-scopes'
import { resolveIncompletePiPayment } from '@/lib/pi/resolve-incomplete-payment'

export async function requirePiBrowserForPayment(): Promise<void> {
  const ready = await isPiBrowserReady()
  if (!ready) {
    throw new Error('PI_BROWSER_REQUIRED')
  }
}

export async function authenticateForPiPayments(): Promise<void> {
  await requirePiBrowserForPayment()
  await initPiSdk()
  const auth = await Promise.resolve(
    window.Pi!.authenticate([...PI_AUTH_SCOPES], resolveIncompletePiPayment),
  )
  // Persist the verified wallet address (wallet_address scope) so future
  // A2U refunds/withdrawals can resolve this user's public key. Best
  // effort only: a refresh failure must never block the payment itself.
  try {
    await fetch('/api/auth/pi-wallet-refresh', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ accessToken: auth.accessToken }),
    })
  } catch { /* ignore */ }
}

export interface PiPayApprovePayload {
  paymentId: string
  purpose: 'PREMIO' | 'APPOINTMENT' | 'INSTANT_CONSULT' | 'PAID_AD'
  amount: number
  planType?: 'MONTHLY' | 'YEARLY' | 'LIFETIME'
  appointmentId?: string
  instantConsultId?: string
  adId?: string
  adPlan?: 'WEEKLY' | 'MONTHLY'
  paymentType?: 'FULL' | 'DEPOSIT'
}

export interface PiPayOptions {
  amount: number
  memo: string
  metadata: Record<string, unknown>
  approvePayload: Omit<PiPayApprovePayload, 'paymentId'>
}

export async function payWithPi(options: PiPayOptions): Promise<{ paymentId: string; txid: string }> {
  await authenticateForPiPayments()

  return new Promise((resolve, reject) => {
    window.Pi!.createPayment(
      {
        amount:   options.amount,
        memo:     options.memo,
        metadata: options.metadata,
      },
      {
        onReadyForServerApproval: async (paymentId: string) => {
          try {
            const res = await fetch('/api/payment/pi/approve', {
              method:  'POST',
              headers: { 'Content-Type': 'application/json' },
              credentials: 'include',
              body:    JSON.stringify({
                paymentId,
                ...options.approvePayload,
              }),
            })
            const data = await res.json()
            if (!isApiSuccess(data)) {
              reject(new Error(getApiError(data) || 'فشلت موافقة الخادم على الدفع'))
            }
          } catch (e) {
            reject(e instanceof Error ? e : new Error('فشلت موافقة الدفع'))
          }
        },
        onReadyForServerCompletion: async (paymentId: string, txid: string) => {
          try {
            const res = await fetch('/api/payment/pi/complete', {
              method:  'POST',
              headers: { 'Content-Type': 'application/json' },
              credentials: 'include',
              body:    JSON.stringify({ paymentId, txid }),
            })
            const data = await res.json()
            if (!isApiSuccess(data)) {
              reject(new Error(getApiError(data) || 'فشل إتمام الدفع'))
              return
            }
            resolve({ paymentId, txid })
          } catch (e) {
            reject(e instanceof Error ? e : new Error('فشل إتمام الدفع'))
          }
        },
        onCancel: () => reject(new Error('PAYMENT_CANCELLED')),
        onError:  (error: Error, payment?: unknown) => {
          if (payment) resolveIncompletePiPayment(payment)
          reject(error)
        },
      },
    )
  })
}

import {
  resolveAppointmentPayment,
  type AppointmentPaymentPolicy,
} from '@/lib/payment/appointment-payment'

export interface PayForAppointmentInput {
  appointmentId: string
  fee: number
  paymentPolicy: AppointmentPaymentPolicy
  depositPercentage?: number
  isDepositPaid?: boolean
  depositAmount?: number | null
  isPaid?: boolean
  /** When true, PAY_ON_SERVICE unlocks post-visit payment */
  serviceCompleted?: boolean
}

/** Appointment fee / deposit via Pi U2A */
export async function payForAppointment(
  input: PayForAppointmentInput,
): Promise<{ paymentId: string; txid: string }> {
  const quote = resolveAppointmentPayment(input)
  if (!quote.requiresPayment || quote.amount <= 0) {
    throw new Error('لا يوجد مبلغ مستحق للدفع')
  }

  return payWithPi({
    amount: quote.amount,
    memo: 'دفع موعد طبي',
    metadata: { purpose: 'APPOINTMENT', appointmentId: input.appointmentId, paymentType: quote.paymentType },
    approvePayload: {
      purpose: 'APPOINTMENT',
      amount: quote.amount,
      appointmentId: input.appointmentId,
      paymentType: quote.paymentType,
    },
  })
}

/** Instant consult fee via Pi U2A (applies platform credit first) */
export async function payForInstantConsult(
  instantConsultId: string,
  fee: number,
): Promise<{ paymentId: string; txid: string }> {
  if (fee <= 0) throw new Error('رسوم الاستشارة غير محددة')

  const creditRes = await fetch(`/api/instant-consult/${instantConsultId}/apply-credit`, {
    method: 'POST',
  })
  const creditData = await creditRes.json()
  if (!creditRes.ok || creditData.success === false || creditData.data?.error) {
    throw new Error(creditData.error?.message ?? creditData.data?.message ?? 'تعذر تطبيق رصيد المنصة')
  }

  const piRemaining = Number(creditData.data?.piRemaining ?? fee)
  if (creditData.data?.fullyPaid || piRemaining <= 0.0001) {
    return { paymentId: 'platform-credit', txid: 'platform-credit' }
  }

  return payWithPi({
    amount: piRemaining,
    memo: 'استشارة فورية',
    metadata: { purpose: 'INSTANT_CONSULT', instantConsultId },
    approvePayload: {
      purpose: 'INSTANT_CONSULT',
      amount: piRemaining,
      instantConsultId,
    },
  })
}

/** Paid sidebar advertisement via Pi U2A */
export async function payForAdvertisement(
  adId: string,
  amount: number,
  adPlan: 'WEEKLY' | 'MONTHLY',
  title: string,
): Promise<{ paymentId: string; txid: string }> {
  if (amount <= 0) throw new Error('سعر الإعلان غير محدد')

  return payWithPi({
    amount,
    memo: `إعلان MRI: ${title.slice(0, 40)}`,
    metadata: { purpose: 'PAID_AD', adId, adPlan },
    approvePayload: {
      purpose: 'PAID_AD',
      amount,
      adId,
      adPlan,
    },
  })
}

/** Premio subscription payment (U2A) */
export async function payForPremioPlan(
  planType: 'MONTHLY' | 'YEARLY' | 'LIFETIME',
  price: number,
  label: string,
): Promise<{ paymentId: string; txid: string }> {
  return payWithPi({
    amount: price,
    memo: `${PREMIO_PRODUCT.memoPrefix} ${label}`,
    metadata: { purpose: PREMIO_PRODUCT.purpose, planType },
    approvePayload: {
      purpose: PREMIO_PRODUCT.purpose,
      amount: price,
      planType,
    },
  })
}

export function piPaymentErrorMessage(err: unknown): string {
  if (err instanceof Error) {
    if (err.message === 'PI_BROWSER_REQUIRED') {
      return 'تعذّر تهيئة Pi للدفع. تأكد أنك داخل Pi Browser ثم أعد تحميل الصفحة.'
    }
    if (err.message === 'PI_SDK_UNAVAILABLE') {
      return 'Pi SDK غير متوفر. افتح التطبيق من Pi Browser'
    }
    if (err.message === 'PAYMENT_CANCELLED') {
      return 'تم إلغاء عملية الدفع'
    }
    return err.message
  }
  // Pi SDK onError may pass a plain object instead of an Error; surface
  // its message/code verbatim rather than a generic fallback.
  if (err && typeof err === 'object') {
    const record = err as Record<string, unknown>
    const parts = [record.code, record.message]
      .filter((part): part is string => typeof part === 'string' && part.length > 0)
    if (parts.length > 0) return parts.join(': ')
    try {
      const serialized = JSON.stringify(err)
      if (serialized && serialized !== '{}') return serialized
    } catch { /* fall through to generic message */ }
  }
  if (typeof err === 'string' && err.length > 0) return err
  return 'حدث خطأ أثناء الدفع'
}
