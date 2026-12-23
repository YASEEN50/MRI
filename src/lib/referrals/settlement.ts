import { prisma } from '@/lib/prisma'
import { ReferralConsentStatus, ReferralStatus } from '@prisma/client'

export { maxSettlementAmount, validateSettlementAmount } from './settlement-amount'

// Paid referral settlement by agreement between the two doctors
// (owner decision 2026-12-23: «حسب اتفاقهم»). The referring doctor
// proposes the amount at creation, the receiving doctor sees it before
// consenting, and on activation the amount moves once from the referring
// doctor's piBalance to the receiver's. No platform percentage is taken
// (the 5% was already settled on the original payment) and the patient
// is never charged again.

export class SettlementBalanceError extends Error {
  constructor() {
    super('REFERRAL_SETTLEMENT_INSUFFICIENT_BALANCE')
  }
}

export class ReferralAlreadyDecidedError extends Error {
  constructor() {
    super('REFERRAL_ALREADY_DECIDED')
  }
}

/**
 * Record one side's consent and, when both sides have approved, activate
 * the referral and settle the agreed amount in the same transaction.
 * Rejection by either side cancels the referral (no renegotiation state;
 * the referring doctor may create a new referral with a new amount).
 * Idempotent: settlementSettledAt plus the balance-guarded debit make a
 * retry or a concurrent second consent unable to settle twice.
 */
export async function applyReferralConsent(
  referralId: string,
  side: 'patient' | 'receiver',
  approved: boolean,
) {
  return prisma.$transaction(async tx => {
    const now = new Date()
    const claimed = await tx.referral.updateMany({
      where: {
        id: referralId,
        status: ReferralStatus.PENDING,
        ...(side === 'patient'
          ? { patientConsentStatus: ReferralConsentStatus.PENDING }
          : { receiverConsentStatus: ReferralConsentStatus.PENDING }),
      },
      data:
        side === 'patient'
          ? {
              patientConsentStatus: approved
                ? ReferralConsentStatus.APPROVED
                : ReferralConsentStatus.REJECTED,
              patientConsentAt: now,
              ...(approved ? {} : { status: ReferralStatus.CANCELLED }),
            }
          : {
              receiverConsentStatus: approved
                ? ReferralConsentStatus.APPROVED
                : ReferralConsentStatus.REJECTED,
              receiverConsentAt: now,
              ...(approved ? {} : { status: ReferralStatus.CANCELLED }),
            },
    })
    if (claimed.count === 0) throw new ReferralAlreadyDecidedError()

    const referral = await tx.referral.findUniqueOrThrow({
      where: { id: referralId },
      select: {
        id: true,
        status: true,
        appointmentId: true,
        isPaidReferral: true,
        settlementAmount: true,
        settlementSettledAt: true,
        patientConsentStatus: true,
        receiverConsentStatus: true,
        fromDoctorId: true,
        toDoctorId: true,
        fromDoctor: { select: { userId: true, firstName: true, lastName: true } },
        toDoctor: { select: { userId: true, firstName: true, lastName: true } },
      },
    })

    const bothApproved =
      referral.patientConsentStatus === ReferralConsentStatus.APPROVED &&
      referral.receiverConsentStatus === ReferralConsentStatus.APPROVED
    if (!approved || !bothApproved || referral.status !== ReferralStatus.PENDING) {
      return referral
    }

    const amount = referral.settlementAmount ? Number(referral.settlementAmount) : 0
    const needsSettlement =
      referral.isPaidReferral &&
      Boolean(referral.toDoctorId) &&
      amount > 0 &&
      !referral.settlementSettledAt

    if (needsSettlement && referral.toDoctorId && referral.toDoctor) {
      const debit = await tx.doctorProfile.updateMany({
        where: { id: referral.fromDoctorId, piBalance: { gte: amount } },
        data: { piBalance: { decrement: amount } },
      })
      if (debit.count === 0) throw new SettlementBalanceError()

      await tx.doctorProfile.update({
        where: { id: referral.toDoctorId },
        data: { piBalance: { increment: amount } },
      })

      // Ledger pair, one row per doctor, so each side sees the movement
      // in their transactions. amountTotal stays 0: this is an internal
      // transfer of already-paid money, not new platform volume, and no
      // platform fee is taken again.
      const notes = (direction: string, counterpartyDoctorId: string) =>
        JSON.stringify({ referralId, direction, counterpartyDoctorId })
      await tx.transaction.createMany({
        data: [
          {
            userId: referral.fromDoctor.userId,
            doctorId: referral.fromDoctorId,
            appointmentId: referral.appointmentId,
            type: 'REFERRAL_SETTLEMENT',
            status: 'COMPLETED',
            amountTotal: 0,
            platformFee: 0,
            receiverAmount: -amount,
            notes: notes('debit', referral.toDoctorId),
          },
          {
            userId: referral.fromDoctor.userId,
            doctorId: referral.toDoctorId,
            appointmentId: referral.appointmentId,
            type: 'REFERRAL_SETTLEMENT',
            status: 'COMPLETED',
            amountTotal: 0,
            platformFee: 0,
            receiverAmount: amount,
            notes: notes('credit', referral.fromDoctorId),
          },
        ],
      })

      const fromName = `د. ${referral.fromDoctor.firstName} ${referral.fromDoctor.lastName}`
      const toName = `د. ${referral.toDoctor.firstName} ${referral.toDoctor.lastName}`
      await tx.notification.createMany({
        data: [
          {
            userId: referral.fromDoctor.userId,
            title: '💸 تسوية إحالة مدفوعة',
            body: `خُصم ${amount} π من رصيدك وسُوّي إلى ${toName} بمبلغ الاتفاق بينكما عند تفعيل الإحالة.`,
            type: 'REFERRAL_SETTLEMENT_DEBIT',
            data: { referralId, amount },
          },
          {
            userId: referral.toDoctor.userId,
            title: '💰 تسوية إحالة مدفوعة',
            body: `أُضيف ${amount} π إلى رصيدك من ${fromName} بمبلغ الاتفاق بينكما عند تفعيل الإحالة.`,
            type: 'REFERRAL_SETTLEMENT_CREDIT',
            data: { referralId, amount },
          },
        ],
      })
    }

    return tx.referral.update({
      where: { id: referralId },
      data: {
        status: ReferralStatus.ACCEPTED,
        ...(needsSettlement ? { settlementSettledAt: now } : {}),
      },
      select: {
        id: true,
        status: true,
        appointmentId: true,
        isPaidReferral: true,
        settlementAmount: true,
        settlementSettledAt: true,
        patientConsentStatus: true,
        receiverConsentStatus: true,
        fromDoctorId: true,
        toDoctorId: true,
        fromDoctor: { select: { userId: true, firstName: true, lastName: true } },
        toDoctor: { select: { userId: true, firstName: true, lastName: true } },
      },
    })
  })
}
