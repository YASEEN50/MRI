export function parseRefundNotes(notes: string | null): Record<string, unknown> {
  try { return JSON.parse(notes ?? '{}') as Record<string, unknown> } catch { return {} }
}

export function mapPatientRefundRow(r: {
  id: string
  amountTotal: { toString(): string } | number
  status: string
  txHash: string | null
  notes: string | null
  createdAt: Date
  appointmentId?: string | null
  user?: { piUsername: string | null; email: string | null }
}) {
  const meta = parseRefundNotes(r.notes)
  return {
    id: r.id,
    amount: Number(meta.walletRefund ?? r.amountTotal),
    creditRefund: Number(meta.creditRefund ?? 0),
    status: r.status,
    piPaymentId: (meta.piPaymentId as string | null) ?? null,
    toAddress: (meta.toAddress as string | null) ?? null,
    txHash: r.txHash,
    instantConsultId: (meta.instantConsultId as string | null) ?? null,
    appointmentId: (meta.appointmentId as string | null) ?? (r as { appointmentId?: string | null }).appointmentId ?? null,
    purpose: (meta.purpose as string | null) ?? null,
    adId: (meta.adId as string | null) ?? null,
    walletMode: (meta.walletMode as string | null) ?? null,
    failureReason: (meta.failureReason as string | null) ?? null,
    nextRetryAt: (meta.nextRetryAt as string | null) ?? null,
    piUsername: (meta.piUsername as string | null) ?? r.user?.piUsername ?? null,
    createdAt: r.createdAt.toISOString(),
    patientContact: r.user?.piUsername ?? r.user?.email ?? undefined,
  }
}

