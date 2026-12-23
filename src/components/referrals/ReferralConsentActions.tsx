'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'

export default function ReferralConsentActions({ referralId }: { referralId: string }) {
  const t = useTranslations('caseFile')
  const router = useRouter()
  const [busy, setBusy] = useState<'APPROVED' | 'REJECTED' | null>(null)
  const [error, setError] = useState(false)

  async function decide(decision: 'APPROVED' | 'REJECTED') {
    setBusy(decision)
    setError(false)
    try {
      const res = await fetch(`/api/referrals/${referralId}/consent`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ decision }),
      })
      if (!res.ok) throw new Error('consent failed')
      router.refresh()
    } catch {
      setError(true)
      setBusy(null)
    }
  }

  return (
    <div className="mt-3">
      <p className="text-sm text-amber-300">{t('consentPending')}</p>
      <div className="mt-2 flex flex-wrap gap-2">
        <button
          type="button"
          disabled={busy !== null}
          onClick={() => decide('APPROVED')}
          className="rounded-lg bg-emerald-500/90 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-500 disabled:opacity-50"
        >
          {t('consentApprove')}
        </button>
        <button
          type="button"
          disabled={busy !== null}
          onClick={() => decide('REJECTED')}
          className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-2 text-sm font-medium text-rose-300 hover:bg-rose-500/20 disabled:opacity-50"
        >
          {t('consentReject')}
        </button>
      </div>
      {error && <p className="mt-2 text-sm text-rose-300">{t('consentError')}</p>}
    </div>
  )
}
