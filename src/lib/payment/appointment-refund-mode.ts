export type AppointmentRefundMode =
  | 'wallet_completed'
  | 'wallet_pending'
  | 'internal_credit'
  | 'preview_no_transaction'
  | 'already_refunded'
  | 'no_payment'
  | 'failed'

export function classifyAppointmentRefund(input: {
  walletMode?: 'completed' | 'pending' | 'skipped'
  creditRefund?: number
  walletRefund?: number
}): AppointmentRefundMode {
  if (input.walletMode === 'completed' && (input.walletRefund ?? 0) > 0.0001) return 'wallet_completed'
  if (input.walletMode === 'pending') return 'wallet_pending'
  if ((input.creditRefund ?? 0) > 0.0001) return 'internal_credit'
  return 'failed'
}
