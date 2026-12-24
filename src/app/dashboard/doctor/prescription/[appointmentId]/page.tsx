// Stable prescription/report route for one appointment. Previously the
// prescription only existed as modal state on the schedule page, so leaving
// it meant there was no path back to that appointment's prescription.
import { notFound, redirect } from 'next/navigation'
import { getServerSession } from 'next-auth'
import { getLocale, getTranslations } from 'next-intl/server'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import DashboardShell from '@/components/dashboard/DashboardShell'
import PrescriptionPageClient from '@/components/doctor/PrescriptionPageClient'
import { getLocaleMeta } from '@/i18n/locales'
import {
  canManagePrescription,
  normalizePrescriptionOrigin,
} from '@/lib/navigation/prescription-paths'

export const dynamic = 'force-dynamic'

export default async function DoctorPrescriptionPage({
  params,
  searchParams,
}: {
  params: Promise<{ appointmentId: string }>
  searchParams: Promise<{ from?: string }>
}) {
  const { appointmentId } = await params
  const { from } = await searchParams
  const session = await getServerSession(authOptions)
  if (!session?.user?.id) redirect('/login?site=full')
  // Same boundary as the prescription API: the appointment's own doctor only
  // (owner preview carries the doctor role/profile). No widening.
  if (session.user.role !== 'DOCTOR') notFound()

  const apt = await prisma.appointment.findFirst({
    where: {
      id: appointmentId,
      deletedAt: null,
      doctor: { userId: session.user.id },
    },
    select: {
      id: true,
      status: true,
      scheduledAt: true,
      client: {
        select: {
          piUsername: true,
          clientProfile: { select: { firstName: true, lastName: true } },
        },
      },
    },
  })
  if (!apt || !canManagePrescription(apt.status)) notFound()

  const locale = await getLocale()
  const tStatus = await getTranslations('appointment.status')
  const dateLocale = getLocaleMeta(locale).dateLocale
  const patientLabel = apt.client.clientProfile
    ? `${apt.client.clientProfile.firstName} ${apt.client.clientProfile.lastName}`
    : apt.client.piUsername
  const appointmentLabel = `${new Date(apt.scheduledAt).toLocaleString(dateLocale, {
    dateStyle: 'medium',
    timeStyle: 'short',
  })} · ${tStatus(apt.status)}`

  return (
    <DashboardShell>
      <PrescriptionPageClient
        appointmentId={apt.id}
        patientLabel={patientLabel}
        appointmentLabel={appointmentLabel}
        from={normalizePrescriptionOrigin(from)}
      />
    </DashboardShell>
  )
}
