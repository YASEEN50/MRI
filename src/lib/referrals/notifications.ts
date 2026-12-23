import { prisma } from '@/lib/prisma'
import { Prisma } from '@prisma/client'
import { REFERRAL_REWARD_PI } from '@/lib/referrals/config'

async function createNotification(
  userId: string,
  title: string,
  body: string,
  type: string,
  data: Prisma.InputJsonValue,
) {
  await prisma.notification.create({
    data: { userId, title, body, type, data },
  })
}

export async function notifyReferralCreated(referralId: string) {
  const ref = await prisma.referral.findUnique({
    where: { id: referralId },
    include: {
      fromDoctor: { select: { firstName: true, lastName: true } },
      toDoctor: { select: { userId: true, firstName: true, lastName: true } },
      toFacility: { select: { userId: true, name: true } },
    },
  })
  const recipientUserId = ref?.toDoctor?.userId ?? ref?.toFacility?.userId
  if (!ref || !recipientUserId) return
  const fromName = `د. ${ref.fromDoctor.firstName} ${ref.fromDoctor.lastName}`
  await createNotification(
    recipientUserId,
    '📋 إحالة مريض جديدة',
    `${fromName} أحال إليك مريضاً. السبب: ${ref.reason}`,
    'REFERRAL_RECEIVED',
    { referralId, fromDoctorId: ref.fromDoctorId },
  )
}

export async function notifyReferralAccepted(referralId: string) {
  const ref = await prisma.referral.findUnique({
    where: { id: referralId },
    include: {
      fromDoctor: { select: { userId: true } },
      toDoctor: { select: { firstName: true, lastName: true } },
      toFacility: { select: { name: true } },
    },
  })
  if (!ref?.fromDoctor?.userId) return
  const toName = ref.toDoctor
    ? `د. ${ref.toDoctor.firstName} ${ref.toDoctor.lastName}`
    : (ref.toFacility?.name ?? 'المنشأة الطبية')
  await createNotification(
    ref.fromDoctor.userId,
    '✅ تم قبول الإحالة',
    `${toName} قبل إحالة المريض.`,
    'REFERRAL_ACCEPTED',
    { referralId },
  )
}

export async function notifyReferralCompleted(referralId: string, rewardPi: number) {
  const ref = await prisma.referral.findUnique({
    where: { id: referralId },
    include: {
      fromDoctor: { select: { userId: true } },
      toDoctor: { select: { firstName: true, lastName: true } },
      toFacility: { select: { name: true } },
    },
  })
  if (!ref?.fromDoctor?.userId) return
  const toName = ref.toDoctor
    ? `د. ${ref.toDoctor.firstName} ${ref.toDoctor.lastName}`
    : (ref.toFacility?.name ?? 'المنشأة الطبية')
  await createNotification(
    ref.fromDoctor.userId,
    '🎁 مكافأة إحالة',
    `اكتملت إحالتك مع ${toName}. تم إضافة ${rewardPi} π إلى رصيدك.`,
    'REFERRAL_REWARD',
    { referralId, rewardPi },
  )
}

export async function notifyReferralCancelled(referralId: string, cancelledByUserId: string) {
  const ref = await prisma.referral.findUnique({
    where: { id: referralId },
    include: {
      fromDoctor: { select: { userId: true, firstName: true, lastName: true } },
      toDoctor: { select: { userId: true, firstName: true, lastName: true } },
      toFacility: { select: { userId: true, name: true } },
    },
  })
  if (!ref) return
  const recipientUserId = ref.toDoctor?.userId ?? ref.toFacility?.userId
  const notifyUserId =
    cancelledByUserId === ref.fromDoctor.userId
      ? recipientUserId
      : ref.fromDoctor.userId
  if (!notifyUserId) return
  await createNotification(
    notifyUserId,
    '❌ إلغاء إحالة',
    'تم إلغاء إحالة مريض.',
    'REFERRAL_CANCELLED',
    { referralId },
  )
}


export async function notifyReferralConsentRequested(referralId: string) {
  const ref = await prisma.referral.findUnique({
    where: { id: referralId },
    include: {
      fromDoctor: { select: { firstName: true, lastName: true } },
      toDoctor: { select: { firstName: true, lastName: true } },
      toFacility: { select: { name: true } },
    },
  })
  if (!ref) return
  const fromName = `د. ${ref.fromDoctor.firstName} ${ref.fromDoctor.lastName}`
  const toName = ref.toDoctor
    ? `د. ${ref.toDoctor.firstName} ${ref.toDoctor.lastName}`
    : (ref.toFacility?.name ?? 'المنشأة الطبية')
  await createNotification(
    ref.clientId,
    '📋 طلب موافقة على إحالة',
    `${fromName} يقترح إحالتك إلى ${toName}. راجع ملف حالتك للموافقة أو الرفض قبل تفعيل الإحالة.`,
    'REFERRAL_CONSENT_REQUESTED',
    { referralId },
  )
}

export async function notifyReferralConsentDecided(referralId: string, approved: boolean) {
  const ref = await prisma.referral.findUnique({
    where: { id: referralId },
    include: { fromDoctor: { select: { userId: true } } },
  })
  if (!ref?.fromDoctor?.userId) return
  await createNotification(
    ref.fromDoctor.userId,
    approved ? '✅ وافق المريض على الإحالة' : '❌ رفض المريض الإحالة',
    approved
      ? 'وافق المريض على الإحالة، وتم تفعيلها وإبلاغ الجهة المُحال إليها.'
      : 'رفض المريض الإحالة، وتم إلغاؤها.',
    approved ? 'REFERRAL_CONSENT_APPROVED' : 'REFERRAL_CONSENT_REJECTED',
    { referralId },
  )
}


export async function notifyReferralReceiverConsentRequested(referralId: string) {
  const ref = await prisma.referral.findUnique({
    where: { id: referralId },
    include: {
      fromDoctor: { select: { firstName: true, lastName: true } },
      toDoctor: { select: { userId: true } },
      toFacility: { select: { userId: true } },
    },
  })
  const recipientUserId = ref?.toDoctor?.userId ?? ref?.toFacility?.userId
  if (!ref || !recipientUserId) return
  const fromName = `د. ${ref.fromDoctor.firstName} ${ref.fromDoctor.lastName}`
  const terms = ref.isPaidReferral
    ? ref.settlementAmount
      ? `إحالة مدفوعة ضمن ما دفعه المريض أصلاً، دون مبلغ إضافي منه. مبلغ التسوية المقترح لك باتفاقكما: ${Number(ref.settlementAmount)} π يُسوّى من رصيد الطبيب المحيل عند تفعيل الإحالة بعد موافقتك وموافقة المريض. قبولك يعني الموافقة على هذا المبلغ.`
      : 'إحالة مدفوعة ضمن ما دفعه المريض أصلاً، دون مبلغ إضافي منه.'
    : `تحويل غير مدفوع: يدفع المريض رسومك (${ref.patientFeeAmount ?? '—'} π) بنفسه بعد موافقته على السعر.`
  await createNotification(
    recipientUserId,
    '📋 طلب قبول إحالة',
    `${fromName} يقترح إحالة مريض إليك. ${terms} السبب: ${ref.reason}`,
    'REFERRAL_RECEIVER_CONSENT_REQUESTED',
    { referralId },
  )
}

export async function notifyReferralActivated(referralId: string) {
  const ref = await prisma.referral.findUnique({
    where: { id: referralId },
    include: {
      fromDoctor: { select: { userId: true } },
      toDoctor: { select: { userId: true, firstName: true, lastName: true } },
      toFacility: { select: { userId: true, name: true } },
    },
  })
  if (!ref) return
  const toName = ref.toDoctor
    ? `د. ${ref.toDoctor.firstName} ${ref.toDoctor.lastName}`
    : (ref.toFacility?.name ?? 'المنشأة الطبية')
  const recipients = [ref.clientId, ref.fromDoctor.userId, ref.toDoctor?.userId ?? ref.toFacility?.userId]
    .filter((v): v is string => Boolean(v))
  for (const userId of [...new Set(recipients)]) {
    await createNotification(
      userId,
      '✅ تم تفعيل الإحالة',
      `وافق المريض و${toName} على الإحالة، وتم تفعيلها.`,
      'REFERRAL_ACTIVATED',
      { referralId },
    )
  }
}

export { REFERRAL_REWARD_PI }
