// src/lib/support/ticket-rules.ts
import { SupportTicketStatus } from '@prisma/client'

export function isClosedSupportStatus(status: SupportTicketStatus): boolean {
  return status === SupportTicketStatus.CLOSED || status === SupportTicketStatus.RESOLVED
}

export function userMayReplyToTicket(status: SupportTicketStatus): boolean {
  return !isClosedSupportStatus(status)
}

export function computeClosedAtForStatusChange(
  nextStatus: SupportTicketStatus,
  now = new Date(),
): Date | null {
  return isClosedSupportStatus(nextStatus) ? now : null
}
