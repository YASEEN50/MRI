import { NextRequest } from 'next/server'
import { PaidAdStatus, PremioStatus, TransactionStatus, TransactionType, WithdrawalStatus } from '@prisma/client'
import { requireOwnerAuth } from '@/infrastructure/auth/providers/role-guard'
import { prisma } from '@/lib/prisma'
import { fromAppError, ok, serverError } from '@/lib/api-response'
import { getPlatformConfig } from '@/lib/payment/platform-config'

export const runtime = 'nodejs'

export async function GET(_req: NextRequest) {
  try {
    const auth = await requireOwnerAuth()
    if (!auth.success) return fromAppError(auth.error)

    const [
      completedTotals, consultRevenue, premioRevenue, adsRevenue, adRefunds, escrowPending,
      doctorPayable, pendingWithdrawals, completedWithdrawals, pendingRefunds,
      activePremios, activeAds, recentTransactions, platformConfig,
    ] = await Promise.all([
      prisma.transaction.aggregate({
        where: { status: TransactionStatus.COMPLETED },
        _sum: { amountTotal: true, platformFee: true, receiverAmount: true },
        _count: { _all: true },
      }),
      prisma.transaction.aggregate({
        where: {
          status: TransactionStatus.COMPLETED,
          type: { in: [TransactionType.APPOINTMENT_FEE, TransactionType.DEPOSIT, TransactionType.FINAL_PAYMENT, TransactionType.INSTANT_CONSULT] },
        },
        _sum: { platformFee: true, amountTotal: true },
      }),
      prisma.transaction.aggregate({
        where: { status: TransactionStatus.COMPLETED, type: TransactionType.PREMIO_PURCHASE },
        _sum: { amountTotal: true },
      }),
      prisma.transaction.aggregate({
        where: { status: TransactionStatus.COMPLETED, type: TransactionType.PAID_AD },
        _sum: { amountTotal: true },
      }),
      // Rejected ads refund in full (owner decision 2026-12-23), so ad
      // revenue is net of completed PAID_AD_REFUND rows.
      prisma.transaction.aggregate({
        where: {
          status: TransactionStatus.COMPLETED,
          type: TransactionType.REFUND,
          notes: { contains: 'PAID_AD_REFUND' },
        },
        _sum: { amountTotal: true },
      }),
      prisma.transaction.aggregate({
        where: {
          status: TransactionStatus.PENDING,
          type: { in: [TransactionType.APPOINTMENT_FEE, TransactionType.DEPOSIT, TransactionType.FINAL_PAYMENT, TransactionType.INSTANT_CONSULT] },
        },
        _sum: { amountTotal: true },
      }),
      prisma.doctorProfile.aggregate({ where: { deletedAt: null }, _sum: { piBalance: true } }),
      prisma.withdrawalRequest.aggregate({
        where: { status: { in: [WithdrawalStatus.PENDING, WithdrawalStatus.PROCESSING] } },
        _sum: { amount: true },
        _count: { _all: true },
      }),
      prisma.withdrawalRequest.aggregate({ where: { status: WithdrawalStatus.COMPLETED }, _sum: { amount: true } }),
      prisma.transaction.aggregate({
        where: { type: TransactionType.REFUND, status: TransactionStatus.PENDING },
        _sum: { amountTotal: true },
        _count: { _all: true },
      }),
      prisma.premio.count({
        where: { status: PremioStatus.ACTIVE, OR: [{ expiryDate: null }, { expiryDate: { gt: new Date() } }] },
      }),
      prisma.paidAdvertisement.count({ where: { status: PaidAdStatus.ACTIVE } }),
      prisma.transaction.findMany({
        orderBy: { createdAt: 'desc' },
        take: 25,
        select: {
          id: true, type: true, status: true, amountTotal: true, platformFee: true,
          receiverAmount: true, txHash: true, createdAt: true,
          user: { select: { email: true, piUsername: true } },
          doctor: { select: { firstName: true, lastName: true } },
        },
      }),
      getPlatformConfig(),
    ])

    const consultationsRev = Number(consultRevenue._sum.platformFee ?? 0)
    const premioRev = Number(premioRevenue._sum.amountTotal ?? 0)
    const adsRev = Number(adsRevenue._sum.amountTotal ?? 0) - Number(adRefunds._sum.amountTotal ?? 0)
    const totalPlatformRevenue = Number(completedTotals._sum.platformFee ?? 0) || (consultationsRev + premioRev + adsRev)

    return ok({
      summary: {
        totalPlatformRevenue,
        consultationsRevenue: consultationsRev,
        premioRevenue: premioRev,
        adsRevenue: adsRev,
        grossVolumePi: Number(completedTotals._sum.amountTotal ?? 0),
        completedTransactionsCount: completedTotals._count._all,
        escrowPendingPi: Number(escrowPending._sum.amountTotal ?? 0),
        doctorPayableBalancePi: Number(doctorPayable._sum.piBalance ?? 0),
        pendingWithdrawalsCount: pendingWithdrawals._count._all,
        pendingWithdrawalsPi: Number(pendingWithdrawals._sum.amount ?? 0),
        completedWithdrawalsPi: Number(completedWithdrawals._sum.amount ?? 0),
        pendingRefundsCount: pendingRefunds._count._all,
        pendingRefundsPi: Number(pendingRefunds._sum.amountTotal ?? 0),
        activePremios,
        activeAds,
        platformFeeRate: platformConfig.platformFeeRate,
        minDoctorWithdrawalPi: platformConfig.minDoctorWithdrawalPi,
      },
      recentTransactions: recentTransactions.map((t) => ({
        id: t.id,
        type: t.type,
        status: t.status,
        amountTotal: Number(t.amountTotal),
        platformFee: Number(t.platformFee),
        receiverAmount: Number(t.receiverAmount),
        txHash: t.txHash,
        createdAt: t.createdAt.toISOString(),
        userLabel: t.user.piUsername ? `@${t.user.piUsername}` : t.user.email ?? '—',
        doctorName: t.doctor ? `د. ${t.doctor.firstName} ${t.doctor.lastName}` : null,
      })),
    })
  } catch (err) {
    console.error('[GET /api/owner/finance]', err)
    return serverError()
  }
}
