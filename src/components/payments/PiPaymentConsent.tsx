'use client'

import Link from 'next/link'
import { useTranslations } from 'next-intl'

export const PI_REFUND_DISCLOSURE_AR =
  'استردادات الاستشارة الفورية (عند الرفض أو انتهاء المهلة): الجزء المدفوع من محفظة Pi يُرجَع إلى محفظتك (A2U)؛ الجزء من رصيد المنصة يُعاد إلى رصيدك الداخلي.'

export const PI_REFUND_DISCLOSURE_EN =
  'Instant consult refunds (rejection or timeout): Pi wallet payments return to your Pi wallet (A2U); platform credit returns to your in-app balance.'

interface PiPaymentConsentProps {
  checked: boolean
  onCheckedChange: (value: boolean) => void
  amount?: number
  serviceLabel?: string
  showRefundNote?: boolean
  locale?: string
}

export default function PiPaymentConsent({
  checked,
  onCheckedChange,
  amount,
  serviceLabel,
  showRefundNote = false,
}: PiPaymentConsentProps) {
  const t = useTranslations('paymentConsent')
  const amountText = amount != null && amount > 0 ? `${amount.toFixed(4)} π` : ''
  const amountPrefix = t('amountPrefix')
  const servicePrefix = t('servicePrefix')

  return (
    <div className="space-y-2 rounded-xl border border-purple-500/20 bg-purple-500/5 px-3 py-3">
      {showRefundNote && (
        <p className="text-slate-400 text-xs leading-relaxed">
          {t('refundDisclosure')}
        </p>
      )}
      <label className="flex items-start gap-2.5 cursor-pointer text-xs text-slate-300 leading-relaxed">
        <input
          type="checkbox"
          checked={checked}
          onChange={(e) => onCheckedChange(e.target.checked)}
          className="mt-0.5 rounded border-white/20"
        />
        <span>
          {t('agreePrefix')}
          {amountText ? ` ${amountPrefix ? `${amountPrefix} ` : ''}${amountText}` : ''}
          {serviceLabel ? ` ${servicePrefix} ${serviceLabel}` : ''} {t('viaText')}{' '}
          <strong className="text-purple-300">Pi Network</strong>
          {t('agreeSuffix')}{' '}
          <Link href="/terms" className="text-emerald-400 hover:underline">
            {t('termsLink')}
          </Link>{' '}
          {t('andText')}{' '}
          <Link href="/privacy" className="text-emerald-400 hover:underline">
            {t('privacyLink')}
          </Link>
          .
        </span>
      </label>
    </div>
  )
}
