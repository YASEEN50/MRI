import { z } from 'zod'

/**
 * Request body for POST /api/admin/patient-refunds.
 *
 * 'auto' completes one row on-chain with the app-wallet seed (no owner
 * txid); 'auto-all' sweeps the whole pending queue; 'complete' is the
 * manual txid fallback. txHash is therefore required ONLY for manual
 * completion — requiring it (via a default '' that fails min(8)) for the
 * auto actions rejected every automatic request before payout logic ran.
 */
export const PatientRefundCompleteSchema = z
  .object({
    action: z.enum(['auto', 'auto-all', 'complete']).default('complete'),
    transactionId: z
      .string({ message: 'معرف الاسترداد (transactionId) مطلوب' })
      .uuid({ message: 'معرف الاسترداد (transactionId) غير صالح' })
      .optional(),
    txHash: z
      .string({ message: 'txid من البلوكشين مطلوب للإتمام اليدوي' })
      .trim()
      .max(128, { message: 'txid من البلوكشين طويل جدًا (128 حرفًا كحد أقصى)' })
      .optional()
      .default(''),
  })
  .superRefine((v, ctx) => {
    if (v.action !== 'auto-all' && !v.transactionId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['transactionId'],
        message: 'معرف الاسترداد (transactionId) مطلوب لهذه العملية',
      })
    }
    if (v.action === 'complete' && v.txHash.length < 8) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['txHash'],
        message: 'txid من البلوكشين مطلوب للإتمام اليدوي ويجب أن يكون 8 أحرف على الأقل',
      })
    }
  })

/** First concrete validation reason, for display instead of a generic message. */
export function patientRefundValidationMessage(error: z.ZodError): string {
  return error.issues[0]?.message ?? 'بيانات طلب الاسترداد غير صحيحة'
}
