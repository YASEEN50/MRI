export interface LocalizableNotification {
  type: string
  title: string
  body: string
  data?: unknown
}

export const NOTIFICATION_TYPE_ICONS: Record<string, string> = {
  APPOINTMENT_CONFIRMED: '✅',
  APPOINTMENT_CANCELLED: '❌',
  APPOINTMENT_BOOKED: '📅',
  APPOINTMENT_REMINDER: '⏰',
  APPOINTMENT_REFUNDED: '↩️',
  REVIEW_REQUESTED: '⭐',
  REVIEW_RECEIVED: '⭐',
  PAYMENT_COMPLETED: '💳',
  DOCTOR_PAYMENT_SETTLED: '💰',
  CHAT_MESSAGE: '💬',
  CHAT_CLOSED: '🔚',
  DOCTOR_APPROVED: '👨‍⚕️',
  DOCTOR_REJECTED: '⚠️',
  DOCTOR_PENDING_REVIEW: '📋',
  AI_VERIFICATION_COMPLETE: '🤖',
  FACILITY_DOCTOR_APPROVED: '🏥',
  FACILITY_PENDING_REVIEW: '🏥',
  FACILITY_APPROVED: '✅',
  FACILITY_REJECTED: '❌',
  AI_APPROVED: '🤖',
  AI_REJECTED: '🔴',
  VERIFIED: '🏅',
  REJECTED: '❌',
  VERIFICATION_SUBMITTED: '📤',
  VERIFICATION_RISK_ALERT: '🚨',
  VERIFICATION_ASSIGNED: '📋',
  REFERRAL_RECEIVED: '📨',
  REFERRAL_ACCEPTED: '✅',
  REFERRAL_REWARD: '🎁',
  REFERRAL_CANCELLED: '↩️',
  INSTANT_CONSULT_REQUEST: '⚡',
  INSTANT_CONSULT_ACCEPTED: '✅',
  INSTANT_CONSULT_PENDING: '⏳',
  INSTANT_CONSULT_REJECTED: '❌',
  INSTANT_CONSULT_REFUNDED: '↩️',
  INSTANT_CONSULT_CANCELLED: '❌',
  SUPPORT_TICKET_NEW: '🎫',
  SUPPORT_TICKET_REPLY: '💬',
  SUPPORT_TICKET_USER_REPLY: '📩',
  SUPPORT_TICKET_ASSIGNED: '📌',
  SUPPORT_TICKET_STATUS: '🔄',
  PAID_AD_SUBMITTED: '📢',
  PAID_AD_PENDING_REVIEW: '📢',
  PAID_AD_REJECTED_REFUNDED: '↩️',
  PAID_AD_REJECTED_REFUND_PENDING: '💸',
  PAID_AD_REJECTED_REFUND_FAILED: '⚠️',
  PUBLICATION_SUBMITTED: '📝',
  PUBLICATION_PENDING_REVIEW: '📝',
  PUBLICATION_APPROVED: '✅',
  PUBLICATION_REJECTED: '❌',
  ACCOUNT_SUSPENDED: '⛔',
  ACCOUNT_RESTORED: '✅',
  ADMIN_ASSIGNED: '🛡️',
  PERMISSIONS_UPDATED: '🔑',
  TASK_ASSIGNED: '📌',
  PREMIO_ACTIVATED: '💎',
  PREMIO_GRANTED: '🎁',
  WITHDRAWAL_REQUESTED: '🏦',
  WITHDRAWAL_COMPLETED: '✅',
  WITHDRAWAL_REJECTED: '❌',
  MEDICAL_RECORD_ISSUED: '🩺',
  LAB_ORDER_CREATED: '🧪',
  LAB_ORDER_RECEIVED: '🧪',
  LAB_ORDER_STATUS: '🔬',
  LAB_RESULT_UPLOADED: '📄',
  SURGERY_SCHEDULED: '🏥',
  SURGERY_CLEARED_FOR_TRAVEL: '✈️',
  SURGERY_TRAVEL_UPDATED: '🧳',
  FOLLOW_PUBLICATION: '📝',
  FOLLOW_AVAILABILITY: '🗓️',
  DEFAULT: '🔔',
}

export function getNotificationIcon(type: string): string {
  return NOTIFICATION_TYPE_ICONS[type] ?? NOTIFICATION_TYPE_ICONS.DEFAULT
}

export function localizeNotification(
  n: LocalizableNotification,
  t: (key: string) => string,
  has: (key: string) => boolean,
): { title: string; body: string } {
  const titleKey = `items.${n.type}.title`
  const bodyKey = `items.${n.type}.body`
  return {
    title: has(titleKey) ? t(titleKey) : n.title,
    body: has(bodyKey) ? t(bodyKey) : n.body,
  }
}
