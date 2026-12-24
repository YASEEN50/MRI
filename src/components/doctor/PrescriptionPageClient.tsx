'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import PrescriptionReportModal from '@/components/doctor/PrescriptionReportModal'
import { markScrollRestoreOnNextNav } from '@/lib/navigation/scroll-restoration'
import {
  prescriptionReturnHref,
  scheduleAppointmentHref,
  type PrescriptionOrigin,
} from '@/lib/navigation/prescription-paths'

interface Props {
  appointmentId: string
  patientLabel?: string | null
  appointmentLabel: string
  from: PrescriptionOrigin
}

export default function PrescriptionPageClient({
  appointmentId,
  patientLabel,
  appointmentLabel,
  from,
}: Props) {
  const router = useRouter()
  const tx = useTranslations('doctorScheduleExtra')
  const returnHref = prescriptionReturnHref(appointmentId, from)
  const caseHref = `/dashboard/case/${encodeURIComponent(appointmentId)}`

  function goBack() {
    const [path, query = ''] = returnHref.split('?')
    // Restore the exact scroll point the doctor left, not the page top.
    markScrollRestoreOnNextNav(path, query)
    router.push(returnHref)
  }

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-8">
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={goBack}
          className="px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-slate-200 text-sm font-medium"
        >
          {tx('rxPageBack')}
        </button>
        <Link
          href={scheduleAppointmentHref(appointmentId)}
          className="px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-slate-200 text-sm font-medium"
        >
          {tx('rxPageBackSchedule')}
        </Link>
        <Link
          href={caseHref}
          className="px-4 py-2 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-300 text-sm font-medium"
        >
          {tx('rxPageOpenCase')}
        </Link>
      </div>
      <p className="mb-4 text-sm text-slate-400">{appointmentLabel}</p>
      <PrescriptionReportModal
        open
        variant="page"
        appointmentId={appointmentId}
        patientLabel={patientLabel}
        onClose={goBack}
      />
    </div>
  )
}
