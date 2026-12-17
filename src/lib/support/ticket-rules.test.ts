import { describe, expect, it } from 'vitest'
import { SupportTicketStatus } from '@prisma/client'
import {
  isClosedSupportStatus,
  userMayReplyToTicket,
  computeClosedAtForStatusChange,
} from '@/lib/support/ticket-rules'

describe('support ticket rules', () => {
  it('treats RESOLVED and CLOSED as closed statuses', () => {
    expect(isClosedSupportStatus(SupportTicketStatus.RESOLVED)).toBe(true)
    expect(isClosedSupportStatus(SupportTicketStatus.CLOSED)).toBe(true)
    expect(isClosedSupportStatus(SupportTicketStatus.OPEN)).toBe(false)
    expect(isClosedSupportStatus(SupportTicketStatus.WAITING_USER)).toBe(false)
    expect(isClosedSupportStatus(SupportTicketStatus.WAITING_SUPPORT)).toBe(false)
  })

  it('blocks replies on closed or resolved tickets only', () => {
    expect(userMayReplyToTicket(SupportTicketStatus.OPEN)).toBe(true)
    expect(userMayReplyToTicket(SupportTicketStatus.WAITING_USER)).toBe(true)
    expect(userMayReplyToTicket(SupportTicketStatus.WAITING_SUPPORT)).toBe(true)
    expect(userMayReplyToTicket(SupportTicketStatus.RESOLVED)).toBe(false)
    expect(userMayReplyToTicket(SupportTicketStatus.CLOSED)).toBe(false)
  })

  it('sets closedAt on closing statuses and clears it when reopening', () => {
    const fixed = new Date('2026-01-01T10:00:00.000Z')
    expect(computeClosedAtForStatusChange(SupportTicketStatus.RESOLVED, fixed)).toEqual(fixed)
    expect(computeClosedAtForStatusChange(SupportTicketStatus.CLOSED, fixed)).toEqual(fixed)
    expect(computeClosedAtForStatusChange(SupportTicketStatus.OPEN, fixed)).toBeNull()
    expect(computeClosedAtForStatusChange(SupportTicketStatus.WAITING_SUPPORT, fixed)).toBeNull()
    expect(computeClosedAtForStatusChange(SupportTicketStatus.WAITING_USER, fixed)).toBeNull()
  })
})
