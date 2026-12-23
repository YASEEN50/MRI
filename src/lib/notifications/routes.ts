import { getChatPath } from '@/lib/chat/paths'

function dashboardAppointmentsPath(role?: string): string {
  if (role === 'DOCTOR') return '/dashboard/doctor/schedule'
  if (role === 'FACILITY') return '/dashboard/facility/overview'
  return '/dashboard/client/appointments'
}

function adminPendingQueuePath(): string {
  return '/dashboard/admin/pending'
}

function instantConsultIdFromData(d: Record<string, unknown>): string | null {
  if (typeof d.requestId === 'string') return d.requestId
  if (typeof d.instantConsultId === 'string') return d.instantConsultId
  return null
}

function doctorReviewPath(d: Record<string, unknown> | null): string {
  if (d && typeof d.sessionId === 'string' && d.sessionId.trim()) {
    return `/admin/verification-v2/${d.sessionId}`
  }
  if (d && typeof d.doctorId === 'string' && d.doctorId.trim()) {
    return `/admin/doctors/${d.doctorId}/verify`
  }
  return adminPendingQueuePath()
}

function facilityReviewPath(d: Record<string, unknown> | null): string {
  if (d && typeof d.facilityId === 'string' && d.facilityId.trim()) {
    return `/admin/facilities/${d.facilityId}/verify`
  }
  return adminPendingQueuePath()
}

/** Deep-link targets for in-app notifications */
export function notificationActionPath(
  type: string,
  data: unknown,
  role?: string,
): string | null {
  const d = data && typeof data === 'object' ? (data as Record<string, unknown>) : null

  if (d) {
    if (typeof d.actionPath === 'string') return d.actionPath
    if (typeof d.href === 'string') return d.href
    if (typeof d.ratingPath === 'string') return d.ratingPath
    if (typeof d.videoPath === 'string') return d.videoPath
  }

  if (type === 'INSTANT_CONSULT_REQUEST') {
    return '/dashboard/doctor/instant-consult'
  }

  if (type === 'AI_VERIFICATION_COMPLETE') {
    return role === 'DOCTOR' ? '/profile' : '/doctor/pending'
  }

  if (type === 'FACILITY_DOCTOR_APPROVED') {
    return '/dashboard/facility/overview'
  }

  if (type === 'FOLLOW_PUBLICATION') {
    if (d && typeof d.publicationId === 'string') return `/publications/${d.publicationId}`
    return '/dashboard/client/following'
  }

  if (type === 'FOLLOW_AVAILABILITY') {
    if (d && d.targetType === 'DOCTOR' && typeof d.targetId === 'string') {
      return `/doctors/${d.targetId}?book=true`
    }
    if (d && d.targetType === 'FACILITY' && typeof d.targetId === 'string') {
      return `/facilities/${d.targetId}`
    }
    return '/dashboard/client/following'
  }

  if (type === 'PUBLICATION_APPROVED' || type === 'PUBLICATION_REJECTED') {
    return '/dashboard/doctor/publications'
  }

  if (type === 'VERIFICATION_ASSIGNED') {
    if (d && typeof d.sessionId === 'string' && d.sessionId.trim()) {
      return `/admin/verification-v2/${d.sessionId}`
    }
    return '/admin/verification-v2'
  }

  if (type === 'DOCTOR_PENDING_REVIEW') {
    return doctorReviewPath(d)
  }

  if (type === 'FACILITY_PENDING_REVIEW') {
    return facilityReviewPath(d)
  }

  if (type === 'VERIFICATION_RISK_ALERT') {
    if (d && (typeof d.sessionId === 'string' || typeof d.doctorId === 'string')) {
      return doctorReviewPath(d)
    }
    return '/admin/verification-v2'
  }

  if (type === 'PUBLICATION_PENDING_REVIEW') {
    return '/admin/publications'
  }

  if (type === 'PAID_AD_PENDING_REVIEW') {
    return role === 'OWNER' ? '/owner/ads' : '/admin/ads'
  }

  if (type === 'PAID_AD_REJECTED_REFUND_FAILED') {
    if (role === 'OWNER') return '/owner/ads'
    if (role === 'ADMIN') return '/admin/ads'
    return '/advertise'
  }

  if (type === 'WITHDRAWAL_REQUESTED') {
    if (role === 'OWNER') return '/owner/withdrawals'
    if (role === 'ADMIN') return '/admin/withdrawals'
    return '/dashboard/doctor/withdrawals'
  }

  if (!d) return null

  const consultId = instantConsultIdFromData(d)

  if (type === 'INSTANT_CONSULT_ACCEPTED') {
    if (typeof d.chatRoomId === 'string') {
      return getChatPath(role, d.chatRoomId)
    }
    return '/consult-now'
  }

  if (
    type === 'INSTANT_CONSULT_PENDING' ||
    type === 'INSTANT_CONSULT_REJECTED' ||
    type === 'INSTANT_CONSULT_REFUNDED' ||
    type === 'INSTANT_CONSULT_CANCELLED'
  ) {
    if (role === 'DOCTOR') return '/dashboard/doctor/instant-consult'
    return '/consult-now'
  }

  if (type === 'REVIEW_REQUESTED' && typeof d.appointmentId === 'string') {
    return `/appointments/${d.appointmentId}/rating`
  }

  if (type === 'REVIEW_REQUESTED' && consultId) {
    return `/consult-now/${consultId}/rating`
  }

  if (
    type === 'SURGERY_SCHEDULED' ||
    type === 'SURGERY_CLEARED_FOR_TRAVEL' ||
    type === 'SURGERY_TRAVEL_UPDATED'
  ) {
    if (role === 'FACILITY') return '/dashboard/facility/appointments'
    if (role === 'DOCTOR') return '/dashboard/doctor/schedule'
    return '/dashboard/client/appointments'
  }

  if (
    type === 'APPOINTMENT_CONFIRMED' ||
    type === 'APPOINTMENT_CANCELLED' ||
    type === 'APPOINTMENT_BOOKED' ||
    type === 'APPOINTMENT_REMINDER' ||
    type === 'APPOINTMENT_REFUNDED'
  ) {
    return dashboardAppointmentsPath(role)
  }

  if (type === 'PAYMENT_COMPLETED' || type === 'DOCTOR_PAYMENT_SETTLED') {
    return role === 'DOCTOR' ? '/dashboard/doctor/transactions' : dashboardAppointmentsPath(role)
  }

  if (type === 'CHAT_MESSAGE' || type === 'CHAT_CLOSED') {
    if (typeof d.roomId === 'string') {
      return getChatPath(role, d.roomId)
    }
    return getChatPath(role)
  }

  if (type === 'REVIEW_RECEIVED') {
    return role === 'FACILITY' ? '/dashboard/facility/reviews' : '/dashboard/doctor/schedule'
  }

  if (
    type === 'REFERRAL_RECEIVED' ||
    type === 'REFERRAL_ACCEPTED' ||
    type === 'REFERRAL_REWARD' ||
    type === 'REFERRAL_CANCELLED'
  ) {
    if (role === 'FACILITY') return '/dashboard/facility/referrals'
    return '/dashboard/doctor/referrals'
  }

  if (
    type === 'SUPPORT_TICKET_NEW' ||
    type === 'SUPPORT_TICKET_REPLY' ||
    type === 'SUPPORT_TICKET_USER_REPLY' ||
    type === 'SUPPORT_TICKET_ASSIGNED' ||
    type === 'SUPPORT_TICKET_STATUS'
  ) {
    if (typeof d.ticketId === 'string') return `/dashboard/support/${d.ticketId}`
    return '/dashboard/support'
  }

  if (type === 'PUBLICATION_SUBMITTED') {
    return role === 'DOCTOR' ? '/dashboard/doctor/publications' : '/admin/publications'
  }

  if (type === 'VERIFICATION_SUBMITTED') {
    return role === 'DOCTOR' ? '/profile' : doctorReviewPath(d)
  }

  if (
    type === 'PAID_AD_SUBMITTED' ||
    type === 'PAID_AD_REJECTED_REFUNDED' ||
    type === 'PAID_AD_REJECTED_REFUND_PENDING'
  ) {
    return '/advertise'
  }

  if (type === 'DOCTOR_APPROVED' || type === 'AI_APPROVED' || type === 'VERIFIED') {
    if (role === 'FACILITY') return '/dashboard/facility/overview'
    return '/dashboard/doctor/schedule'
  }

  if (type === 'DOCTOR_REJECTED' || type === 'AI_REJECTED' || type === 'REJECTED') {
    if (role === 'FACILITY') return '/facility/pending'
    return '/doctor/pending'
  }

  if (type === 'FACILITY_APPROVED') {
    return '/dashboard/facility/overview'
  }

  if (type === 'FACILITY_REJECTED') {
    return '/facility/pending'
  }

  if (type === 'ACCOUNT_SUSPENDED') {
    return '/login'
  }

  if (type === 'ACCOUNT_RESTORED') {
    return dashboardAppointmentsPath(role)
  }

  if (type === 'ADMIN_ASSIGNED' || type === 'PERMISSIONS_UPDATED') {
    return role === 'OWNER' ? '/owner' : '/admin'
  }

  if (type === 'TASK_ASSIGNED') {
    return '/admin/tasks'
  }

  if (type === 'PREMIO_ACTIVATED' || type === 'PREMIO_GRANTED') {
    return role === 'DOCTOR' ? '/dashboard/doctor/premio' : '/dashboard/client/appointments'
  }

  if (type === 'WITHDRAWAL_COMPLETED' || type === 'WITHDRAWAL_REJECTED') {
    return '/dashboard/doctor/withdrawals'
  }

  if (type === 'MEDICAL_RECORD_ISSUED') {
    if (typeof d.recordId === 'string') return `/dashboard/client/medical-records?rx=${d.recordId}`
    return '/dashboard/client/medical-records'
  }
  if (
    type === 'LAB_ORDER_CREATED' ||
    type === 'LAB_ORDER_RECEIVED' ||
    type === 'LAB_ORDER_STATUS' ||
    type === 'LAB_RESULT_UPLOADED'
  ) {
    if (role === 'FACILITY') return '/dashboard/facility/labs'
    if (role === 'DOCTOR') return '/dashboard/doctor/labs'
    return '/dashboard/client/labs'
  }

  return null
}
