import { describe, expect, it } from 'vitest'
import { notificationActionPath } from '@/lib/notifications/routes'

describe('notificationActionPath', () => {
  it('routes instant consult request to doctor inbox', () => {
    expect(
      notificationActionPath('INSTANT_CONSULT_REQUEST', { requestId: 'abc' }, 'DOCTOR'),
    ).toBe('/dashboard/doctor/instant-consult')
  })

  it('routes chat message to doctor chat room', () => {
    expect(
      notificationActionPath('CHAT_MESSAGE', { roomId: 'room-1' }, 'DOCTOR'),
    ).toBe('/dashboard/doctor/chat?room=room-1')
  })

  it('routes appointment booked for doctor to schedule', () => {
    expect(
      notificationActionPath('APPOINTMENT_BOOKED', { appointmentId: 'apt-1' }, 'DOCTOR'),
    ).toBe('/dashboard/doctor/schedule')
  })

  it('prefers explicit actionPath in payload', () => {
    expect(
      notificationActionPath('INSTANT_CONSULT_ACCEPTED', {
        requestId: 'x',
        actionPath: '/dashboard/client/chat?room=r1',
      }),
    ).toBe('/dashboard/client/chat?room=r1')
  })

  it('routes withdrawal notifications to withdrawals page', () => {
    expect(
      notificationActionPath('WITHDRAWAL_COMPLETED', {}, 'DOCTOR'),
    ).toBe('/dashboard/doctor/withdrawals')
  })

  it('routes publication submitted for doctor', () => {
    expect(
      notificationActionPath('PUBLICATION_SUBMITTED', {}, 'DOCTOR'),
    ).toBe('/dashboard/doctor/publications')
  })

  it('routes verification submitted for doctor to profile', () => {
    expect(
      notificationActionPath('VERIFICATION_SUBMITTED', {}, 'DOCTOR'),
    ).toBe('/profile')
  })

  it('routes facility approval, rejection, and reviews accurately', () => {
    expect(notificationActionPath('FACILITY_APPROVED', {}, 'FACILITY')).toBe('/dashboard/facility/overview')
    expect(notificationActionPath('FACILITY_REJECTED', {}, 'FACILITY')).toBe('/facility/pending')
    expect(notificationActionPath('REVIEW_RECEIVED', {}, 'FACILITY')).toBe('/dashboard/facility/reviews')
  })

  it('routes all support ticket notification types accurately', () => {
    expect(notificationActionPath('SUPPORT_TICKET_NEW', { ticketId: 't-1' }, 'OWNER')).toBe('/dashboard/support/t-1')
    expect(notificationActionPath('SUPPORT_TICKET_REPLY', { ticketId: 't-2' }, 'CLIENT')).toBe('/dashboard/support/t-2')
    expect(notificationActionPath('SUPPORT_TICKET_USER_REPLY', { ticketId: 't-3' }, 'ADMIN')).toBe('/dashboard/support/t-3')
    expect(notificationActionPath('SUPPORT_TICKET_ASSIGNED', { ticketId: 't-4' }, 'ADMIN')).toBe('/dashboard/support/t-4')
    expect(notificationActionPath('SUPPORT_TICKET_STATUS', { ticketId: 't-5' }, 'DOCTOR')).toBe('/dashboard/support/t-5')
    expect(notificationActionPath('SUPPORT_TICKET_NEW', {}, 'OWNER')).toBe('/dashboard/support')
  })

  it('routes AI verification, facility doctor, publication review, and assignment notifications', () => {
    expect(notificationActionPath('AI_VERIFICATION_COMPLETE', null, 'DOCTOR')).toBe('/profile')
    expect(notificationActionPath('FACILITY_DOCTOR_APPROVED', null, 'FACILITY')).toBe('/dashboard/facility/overview')
    expect(notificationActionPath('PUBLICATION_APPROVED', null, 'DOCTOR')).toBe('/dashboard/doctor/publications')
    expect(notificationActionPath('PUBLICATION_REJECTED', null, 'DOCTOR')).toBe('/dashboard/doctor/publications')
    expect(notificationActionPath('VERIFICATION_ASSIGNED', { sessionId: 'sess-9' }, 'ADMIN')).toBe('/admin/verification-v2/sess-9')
    expect(notificationActionPath('VERIFICATION_ASSIGNED', {}, 'ADMIN')).toBe('/admin/verification-v2')
  })

  it('deep-links pending doctor, facility, risk alert, and withdrawal reviews instead of /owner', () => {
    expect(
      notificationActionPath('DOCTOR_PENDING_REVIEW', { doctorId: 'doc-1', sessionId: 'sess-1' }, 'OWNER'),
    ).toBe('/admin/verification-v2/sess-1')
    expect(
      notificationActionPath('DOCTOR_PENDING_REVIEW', { doctorId: 'doc-2', sessionId: null }, 'OWNER'),
    ).toBe('/admin/doctors/doc-2/verify')
    expect(
      notificationActionPath('DOCTOR_PENDING_REVIEW', null, 'OWNER'),
    ).toBe('/dashboard/admin/pending')
    expect(
      notificationActionPath('FACILITY_PENDING_REVIEW', { facilityId: 'fac-1' }, 'OWNER'),
    ).toBe('/admin/facilities/fac-1/verify')
    expect(
      notificationActionPath('FACILITY_PENDING_REVIEW', null, 'ADMIN'),
    ).toBe('/dashboard/admin/pending')
    expect(
      notificationActionPath('VERIFICATION_RISK_ALERT', { doctorId: 'doc-3', sessionId: 'sess-3' }, 'OWNER'),
    ).toBe('/admin/verification-v2/sess-3')
    expect(
      notificationActionPath('PUBLICATION_PENDING_REVIEW', null, 'OWNER'),
    ).toBe('/admin/publications')
    expect(
      notificationActionPath('PAID_AD_PENDING_REVIEW', null, 'OWNER'),
    ).toBe('/owner/ads')
    expect(
      notificationActionPath('WITHDRAWAL_REQUESTED', { withdrawalId: 'w-1' }, 'OWNER'),
    ).toBe('/owner/withdrawals')
    expect(
      notificationActionPath('WITHDRAWAL_REQUESTED', { withdrawalId: 'w-1' }, 'ADMIN'),
    ).toBe('/admin/withdrawals')
    expect(
      notificationActionPath('WITHDRAWAL_REQUESTED', { withdrawalId: 'w-1' }, 'DOCTOR'),
    ).toBe('/dashboard/doctor/withdrawals')
  })

  it('routes lab order notifications by role', () => {
    expect(notificationActionPath('LAB_ORDER_RECEIVED', { orderId: 'l-1' }, 'FACILITY')).toBe('/dashboard/facility/labs')
    expect(notificationActionPath('LAB_RESULT_UPLOADED', { orderId: 'l-1' }, 'DOCTOR')).toBe('/dashboard/doctor/labs')
    expect(notificationActionPath('LAB_ORDER_CREATED', { orderId: 'l-1' }, 'CLIENT')).toBe('/dashboard/client/labs')
  })

  it('routes surgery travel notifications by role', () => {
    expect(notificationActionPath('SURGERY_SCHEDULED', { appointmentId: 'a-1' }, 'CLIENT')).toBe('/dashboard/client/appointments')
    expect(notificationActionPath('SURGERY_CLEARED_FOR_TRAVEL', { appointmentId: 'a-1' }, 'CLIENT')).toBe('/dashboard/client/appointments')
    expect(notificationActionPath('SURGERY_TRAVEL_UPDATED', { appointmentId: 'a-1' }, 'FACILITY')).toBe('/dashboard/facility/appointments')
    expect(notificationActionPath('SURGERY_TRAVEL_UPDATED', { appointmentId: 'a-1' }, 'DOCTOR')).toBe('/dashboard/doctor/schedule')
  })
})
