import {
  TransactionStatus,
  TransactionType,
  WithdrawalStatus,
} from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { piPaymentService } from '@/infrastructure/pi-network/pi-payment.service'
import { getPlatformConfig } from '@/lib/payment/platform-config'
import {
  isCancelledPaymentError,
  isTooManyCancelledPayments,
  parseOngoingPaymentId,
  translateA2UError,
} from '@/lib/pi/a2u-errors'
import { PI_PAYMENTS_NOT_CONFIGURED_MSG } from '@/lib/pi/pi-api-key'

/** Format raw Pi / A2U errors into explicit, safe Arabic messages for admin withdrawal actions. */
export function formatWithdrawalPiError(raw: string, stage: 'start' | 'complete'): string {
  const msg = raw.trim()
  if (!msg) {
    return stage === 'start'
      ? 'تعذر إنشاء دفعة A2U عبر Pi Network — بقي الطلب قيد الانتظار.'
      : 'تعذر إتمام دفعة Pi — بقي الطلب قيد المعالجة.'
  }

  if (msg.includes('PI_API_KEY') || msg.includes(PI_PAYMENTS_NOT_CONFIGURED_MSG)) {
    return PI_PAYMENTS_NOT_CONFIGURED_MSG
  }

  const ongoingId = parseOngoingPaymentId(msg)
  if (ongoingId) {
    return `لدى هذا الحساب دفعة A2U جارية غير مكتملة عند Pi (${ongoingId}). لا تسمح Pi بإنشاء دفعة ثانية لنفس المستخدم قبل إتمام أو إلغاء الدفعة الجارية (مثل استرداد معلّق على نفس الحساب).${stage === 'start' ? ' بقي طلب السحب قيد الانتظار ولم يتحرك مبلغ.' : ''}`
  }

  if (isTooManyCancelledPayments(msg)) {
    return 'رفضت Pi إنشاء دفعة A2U جديدة مؤقتًا بسبب كثرة الدفعات الملغية في التطبيق (too_many_cancelled_payments). بقي طلب السحب قيد الانتظار ولم يتحرك مبلغ.'
  }

  if (isCancelledPaymentError(msg)) {
    return 'هذه الدفعة ملغاة عند Pi (cancelled_payment) ولا يمكن إكمالها. لا ترسل مبلغًا يدويًا لهذه الدفعة.'
  }

  if (msg.includes('missing_scope') && msg.includes('wallet_address')) {
    return 'المستلم لم يفوّض عنوان محفظته (wallet_address) بعد. يجب أن يسجل الدخول عبر Pi Browser ويوافق على تفويض المحفظة، وبقي طلب السحب كما هو.'
  }

  if (/same wallet|own wallet|to yourself|from_address.*to_address/i.test(msg)) {
    return 'لا يمكن تحويل Pi من محفظة التطبيق إلى نفس المحفظة نفسها. استخدم حساب/محفظة مستلم مختلفة عن محفظة التطبيق.'
  }

  if (/insufficient.*(balance|funds)|underfunded/i.test(msg)) {
    return 'رصيد محفظة التطبيق غير كافٍ لإتمام هذا السحب على Pi Network.'
  }

  const jsonStart = msg.indexOf('{')
  if (jsonStart >= 0) {
    try {
      const parsed = JSON.parse(msg.slice(jsonStart)) as Record<string, unknown>
      const code = typeof parsed.error === 'string' ? parsed.error.trim() : ''
      const detail =
        typeof parsed.error_message === 'string'
          ? parsed.error_message.trim()
          : typeof parsed.message === 'string'
            ? parsed.message.trim()
            : ''
      if (code) {
        const suffix = detail && detail !== code ? ` — ${detail.slice(0, 140)}` : ''
        return `رفضت Pi عملية السحب (${code}${suffix}). بقي الطلب كما هو ولم يتحرك مبلغ.`
      }
    } catch {
      // fall through to generic translation
    }
  }

  const translated = translateA2UError(msg)
  if (translated !== msg) {
    return translated.replaceAll('استرداد', 'سحب').replaceAll('الاسترداد', 'السحب')
  }

  const statusMatch = msg.match(/Pi (?:A2U create|complete) failed:\s*(\d{3})/)
  if (statusMatch) {
    return `فشلت استجابة Pi Network (HTTP ${statusMatch[1]}) وبقي طلب السحب كما هو ولم يتحرك مبلغ. راجع سجلات الخادم للتفاصيل.`
  }

  return stage === 'start'
    ? 'تعذر إنشاء دفعة A2U عبر Pi Network وبقي طلب السحب قيد الانتظار.'
    : 'تعذر إتمام دفعة Pi وبقي طلب السحب قيد المعالجة.'
}

export const MIN_DOCTOR_WITHDRAWAL_PI = 1

function txNotes(payload: Record<string, unknown>) {
  return JSON.stringify(payload)
}

function roundPi(n: number): number {
  return Math.round(n * 10000) / 10000
}

/** Avoid repeating "د." / "Dr." when a doctor's firstName already contains a prefix. */
export function formatDoctorWithdrawalName(firstName: string, lastName: string): string {
  const full = [firstName, lastName].map((s) => s.trim()).filter(Boolean).join(' ')
  if (!full) return 'طبيب'
  if (/^(?:د\.|د\s+|dr\.?\s+)/i.test(full)) return full
  return `د. ${full}`
}

export function mapWithdrawalRow(r: {
  id: string
  amount: { toString(): string } | number
  status: WithdrawalStatus
  piUsername: string | null
  piPaymentId: string | null
  toAddress: string | null
  txHash: string | null
  rejectionReason: string | null
  createdAt: Date
  reviewedAt: Date | null
  doctor?: {
    firstName: string
    lastName: string
    user: { piUsername: string | null; email: string | null }
  }
}) {
  return {
    id: r.id,
    amount: Number(r.amount),
    status: r.status,
    piUsername: r.piUsername,
    piPaymentId: r.piPaymentId,
    toAddress: r.toAddress,
    txHash: r.txHash,
    rejectionReason: r.rejectionReason,
    createdAt: r.createdAt.toISOString(),
    reviewedAt: r.reviewedAt?.toISOString() ?? null,
    doctorName: r.doctor
      ? formatDoctorWithdrawalName(r.doctor.firstName, r.doctor.lastName)
      : undefined,
    doctorContact:
      r.doctor?.user.piUsername ?? r.doctor?.user.email ?? undefined,
  }
}

/** Doctor requests payout from internal piBalance to linked Pi wallet. */
export async function requestDoctorWithdrawal(
  userId: string,
  amountRaw: number,
): Promise<{ ok: true; id: string } | { ok: false; message: string }> {
  const amount = roundPi(amountRaw)
  if (amount < MIN_DOCTOR_WITHDRAWAL_PI) {
    return { ok: false, message: `الحد الأدنى للسحب ${MIN_DOCTOR_WITHDRAWAL_PI} π` }
  }

  const doctor = await prisma.doctorProfile.findUnique({
    where: { userId },
    select: {
      id: true,
      piBalance: true,
      approvalStatus: true,
      user: { select: { piUid: true, piUsername: true } },
    },
  })
  if (!doctor) return { ok: false, message: 'ملف الطبيب غير موجود' }
  if (!doctor.user.piUid) {
    return {
      ok: false,
      message: 'اربط حساب Pi أولاً من الملف الشخصي (تسجيل دخول عبر Pi Browser)',
    }
  }

  // Pi's Platform API exposes no KYC status (UserDTO is uid/username/
  // scopes only), so the old invented /v2/users/{uid} kyc_verified check
  // rejected every doctor. Protection is: Pi-authenticated piUid bound
  // to this account + platform-approved professional verification +
  // atomic balance lock + one open request. Pi itself enforces KYC for
  // mainnet wallet migration/receiving.
  if (doctor.approvalStatus !== 'APPROVED') {
    return { ok: false, message: 'يجب اعتماد توثيقك المهني في المنصة قبل سحب المستحقات' }
  }

  const balance = Number(doctor.piBalance)
  if (amount > balance + 0.0001) {
    return { ok: false, message: `رصيدك المتاح ${balance.toFixed(4)} π فقط` }
  }

  const open = await prisma.withdrawalRequest.findFirst({
    where: {
      doctorId: doctor.id,
      status: { in: [WithdrawalStatus.PENDING, WithdrawalStatus.PROCESSING] },
    },
    select: { id: true },
  })
  if (open) {
    return { ok: false, message: 'لديك طلب سحب قيد المعالجة — انتظر اكتماله' }
  }

  const created = await prisma.$transaction(async (db) => {
    const locked = await db.doctorProfile.updateMany({
      where: { id: doctor.id, piBalance: { gte: amount } },
      data: { piBalance: { decrement: amount } },
    })
    if (locked.count === 0) {
      throw new Error('INSUFFICIENT_BALANCE')
    }

    const tx = await db.transaction.create({
      data: {
        userId,
        doctorId: doctor.id,
        type: TransactionType.DOCTOR_WITHDRAWAL,
        status: TransactionStatus.PENDING,
        amountTotal: amount,
        platformFee: 0,
        receiverAmount: amount,
        receiverWallet: doctor.user.piUsername ?? undefined,
        notes: txNotes({ purpose: 'DOCTOR_WITHDRAWAL' }),
      },
    })

    const wr = await db.withdrawalRequest.create({
      data: {
        doctorId: doctor.id,
        userId,
        amount,
        piUid: doctor.user.piUid!,
        piUsername: doctor.user.piUsername,
        transactionId: tx.id,
      },
    })

    await db.transaction.update({
      where: { id: tx.id },
      data: { notes: txNotes({ purpose: 'DOCTOR_WITHDRAWAL', withdrawalId: wr.id }) },
    })

    return wr
  }).catch((err: Error) => {
    if (err.message === 'INSUFFICIENT_BALANCE') return null
    throw err
  })

  if (!created) return { ok: false, message: 'رصيد غير كافٍ' }

  await prisma.notification.create({
    data: {
      userId,
      title: '📤 طلب سحب',
      body: `طلب سحب ${amount.toFixed(4)} π — بانتظار موافقة الإدارة`,
      type: 'WITHDRAWAL_REQUESTED',
      data: { withdrawalId: created.id, amount },
    },
  })

  return { ok: true, id: created.id }
}

/** Admin starts Pi A2U payment (PROCESSING) or completes with blockchain txid. */
export async function processWithdrawalByAdmin(
  withdrawalId: string,
  adminUserId: string,
  action: 'start' | 'complete' | 'reject',
  opts?: { txHash?: string; rejectionReason?: string },
): Promise<
  | { ok: true; status: WithdrawalStatus; toAddress?: string; piPaymentId?: string }
  | { ok: false; message: string }
> {
  const wr = await prisma.withdrawalRequest.findUnique({
    where: { id: withdrawalId },
    include: {
      doctor: { select: { userId: true } },
    },
  })
  if (!wr) return { ok: false, message: 'طلب السحب غير موجود' }

  // The automatic engine owns this request once it has leased it; manual
  // intervention could pay it twice or refund a payout already sent.
  if (wr.attempts > 0 && (wr.status === WithdrawalStatus.PENDING || wr.status === WithdrawalStatus.PROCESSING)) {
    return { ok: false, message: 'هذا السحب يُنفَّذ آلياً ولا يمكن تعديله يدوياً' }
  }

  if (action === 'reject') {
    if (
      wr.status !== WithdrawalStatus.PENDING &&
      wr.status !== WithdrawalStatus.PROCESSING
    ) {
      return { ok: false, message: 'لا يمكن رفض هذا الطلب' }
    }
    const reason = opts?.rejectionReason?.trim() || 'مرفوض من الإدارة'

    const rejected = await prisma.$transaction(async (db) => {
      const claimed = await db.withdrawalRequest.updateMany({
        where: {
          id: withdrawalId,
          status: { in: [WithdrawalStatus.PENDING, WithdrawalStatus.PROCESSING] },
          attempts: 0,
        },
        data: {
          status: WithdrawalStatus.REJECTED,
          rejectionReason: reason,
          reviewedBy: adminUserId,
          reviewedAt: new Date(),
        },
      })
      if (claimed.count === 0) return false
      await db.doctorProfile.update({
        where: { id: wr.doctorId },
        data: { piBalance: { increment: Number(wr.amount) } },
      })
      if (wr.transactionId) {
        await db.transaction.update({
          where: { id: wr.transactionId },
          data: { status: TransactionStatus.FAILED },
        })
      }
      return true
    })
    if (!rejected) {
      return { ok: false, message: 'تمت معالجة هذا الطلب مسبقاً' }
    }

    await prisma.notification.create({
      data: {
        userId: wr.doctor.userId,
        title: '❌ رُفض طلب السحب',
        body: `${reason} — أُعيد ${Number(wr.amount).toFixed(4)} π لرصيدك`,
        type: 'WITHDRAWAL_REJECTED',
        data: { withdrawalId },
      },
    })

    return { ok: true, status: WithdrawalStatus.REJECTED }
  }

  if (action === 'start') {
    const claimed = await prisma.withdrawalRequest.updateMany({
      where: { id: withdrawalId, status: WithdrawalStatus.PENDING, attempts: 0 },
      data: {
        status: WithdrawalStatus.PROCESSING,
        reviewedBy: adminUserId,
        reviewedAt: new Date(),
      },
    })
    if (claimed.count === 0) {
      return { ok: false, message: 'الطلب ليس بانتظار البدء أو قيد المعالجة بالفعل' }
    }

    const amount = Number(wr.amount)
    let piPaymentId = wr.piPaymentId
    let toAddress = wr.toAddress

    if (!piPaymentId) {
      try {
        const payment = await piPaymentService.createA2UPayment({
          uid: wr.piUid,
          amount,
          memo: `MRI سحب مستحقات — ${wr.piUsername ?? wr.piUid.slice(0, 8)}`,
          metadata: { withdrawalId, doctorId: wr.doctorId },
        })
        piPaymentId = payment.paymentId
        toAddress = payment.toAddress ?? null
      } catch (err) {
        await prisma.withdrawalRequest.update({
          where: { id: withdrawalId },
          data: { status: WithdrawalStatus.PENDING },
        }).catch(() => {})
        const raw = err instanceof Error ? err.message : String(err)
        console.error('[processWithdrawalByAdmin:start]', raw)
        return { ok: false, message: formatWithdrawalPiError(raw, 'start') }
      }
    }

    await prisma.withdrawalRequest.update({
      where: { id: withdrawalId },
      data: { piPaymentId, toAddress },
    })

    return {
      ok: true,
      status: WithdrawalStatus.PROCESSING,
      piPaymentId: piPaymentId ?? undefined,
      toAddress: toAddress ?? undefined,
    }
  }

  // complete
  const txHash = opts?.txHash?.trim()
  if (!txHash) return { ok: false, message: 'معرف المعاملة على البلوكشين (txid) مطلوب' }
  if (!wr.piPaymentId) return { ok: false, message: 'معرف دفع Pi غير موجود — أعد «بدء التحويل»' }

  const claimedComplete = await prisma.withdrawalRequest.updateMany({
    where: { id: withdrawalId, status: WithdrawalStatus.PROCESSING },
    data: {
      status: WithdrawalStatus.COMPLETED,
      txHash,
      reviewedBy: adminUserId,
      reviewedAt: new Date(),
    },
  })
  if (claimedComplete.count === 0) {
    return { ok: false, message: 'يجب بدء التحويل أولاً أو تم إتمامه مسبقاً' }
  }

  try {
    await piPaymentService.completePayment(wr.piPaymentId, txHash)
  } catch (err) {
    await prisma.withdrawalRequest.update({
      where: { id: withdrawalId },
      data: { status: WithdrawalStatus.PROCESSING, txHash: null },
    }).catch(() => {})
    const raw = err instanceof Error ? err.message : String(err)
    console.error('[processWithdrawalByAdmin:complete]', raw)
    return { ok: false, message: formatWithdrawalPiError(raw, 'complete') }
  }

  if (wr.transactionId) {
    await prisma.transaction.update({
      where: { id: wr.transactionId },
      data: { status: TransactionStatus.COMPLETED, txHash },
    })
  }

  await prisma.notification.create({
    data: {
      userId: wr.doctor.userId,
      title: '✅ تم تحويل المستحقات',
      body: `وصل ${Number(wr.amount).toFixed(4)} π إلى محفظة Pi (@${wr.piUsername ?? 'حسابك'})`,
      type: 'WITHDRAWAL_COMPLETED',
      data: { withdrawalId, txHash, amount: Number(wr.amount) },
    },
  })

  return { ok: true, status: WithdrawalStatus.COMPLETED }
}

export async function listDoctorWithdrawals(userId: string) {
  const { minDoctorWithdrawalPi } = await getPlatformConfig()
  const doctor = await prisma.doctorProfile.findUnique({
    where: { userId },
    select: { id: true, piBalance: true },
  })
  if (!doctor) return { balance: 0, requests: [] as ReturnType<typeof mapWithdrawalRow>[] }

  let rows: Awaited<ReturnType<typeof prisma.withdrawalRequest.findMany>> = []
  try {
    rows = await prisma.withdrawalRequest.findMany({
      where: { doctorId: doctor.id },
      orderBy: { createdAt: 'desc' },
      take: 30,
    })
  } catch (err) {
    console.error('[listDoctorWithdrawals] withdrawal_requests query failed — run migrate deploy?', err)
  }

  return {
    balance: Number(doctor.piBalance),
    minWithdrawal: minDoctorWithdrawalPi,
    requests: rows.map(mapWithdrawalRow),
  }
}

export async function listAdminWithdrawals() {
  const rows = await prisma.withdrawalRequest.findMany({
    orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
    take: 100,
    include: {
      doctor: {
        select: {
          firstName: true,
          lastName: true,
          piBalance: true,
          user: { select: { piUsername: true, email: true } },
        },
      },
    },
  })

  return rows.map((r) => ({
    ...mapWithdrawalRow(r),
    doctorBalance: Number(r.doctor.piBalance),
  }))
}
