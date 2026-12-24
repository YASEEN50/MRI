// src/app/dashboard/case/[appointmentId]/page.tsx
// Unified case file: one page aggregating the appointment, its lab orders
// and results, prescriptions/records, referrals and the surgery/travel
// decision. Read-only aggregation over existing entities, no schema change.
import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { getServerSession } from 'next-auth'
import { getLocale, getTranslations } from 'next-intl/server'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import DashboardShell from '@/components/dashboard/DashboardShell'
import { getLocaleMeta } from '@/i18n/locales'
import ReferralConsentActions from '@/components/referrals/ReferralConsentActions'
import {
  canManagePrescription,
  prescriptionHref,
} from '@/lib/navigation/prescription-paths'

export const dynamic = 'force-dynamic'

function Section({
  title,
  action,
  children,
}: {
  title: string
  action?: React.ReactNode
  children: React.ReactNode
}) {
  return (
    <section className="rounded-2xl border border-white/[0.08] bg-white/[0.03] p-5">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <h2 className="text-base font-semibold text-white">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  )
}

function Row({ label, value }: { label: string; value?: React.ReactNode }) {
  if (value === undefined || value === null || value === '') return null
  return (
    <div className="flex items-start justify-between gap-4 py-1.5 text-sm">
      <span className="text-slate-500 shrink-0">{label}</span>
      <span className="text-slate-200 text-end">{value}</span>
    </div>
  )
}

export default async function CaseFilePage({
  params,
}: {
  params: Promise<{ appointmentId: string }>
}) {
  const { appointmentId } = await params
  const session = await getServerSession(authOptions)
  if (!session?.user?.id) redirect('/login?site=full')

  const t = await getTranslations('caseFile')
  const tStatus = await getTranslations('appointment.status')
  const tLabStatus = await getTranslations('labOrders.statuses')
  const tRefStatus = await getTranslations('dashboard.referrals.status')
  const tTravel = await getTranslations('appointment.surgery.travelStatus')
  const tRecordType = await getTranslations('dashboard.medical_records.types')
  const tRx = await getTranslations('doctorScheduleExtra')
  const locale = await getLocale()
  const dateLocale = getLocaleMeta(locale).dateLocale
  const fmtDate = (d: Date) =>
    d.toLocaleString(dateLocale, {
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    })

  const apt = await prisma.appointment.findFirst({
    where: { id: appointmentId, deletedAt: null },
    include: {
      client: {
        select: {
          id: true,
          piUsername: true,
          clientProfile: { select: { id: true, firstName: true, lastName: true } },
        },
      },
      doctor: {
        select: { id: true, userId: true, firstName: true, lastName: true, specialization: true },
      },
      facility: { select: { id: true, userId: true, name: true } },
    },
  })
  if (!apt) notFound()

  const role = session.user.role
  const isOwnerOrAdmin = role === 'OWNER' || role === 'ADMIN' || Boolean(session.user.isOwnerPreview)
  const canView =
    isOwnerOrAdmin ||
    apt.clientId === session.user.id ||
    apt.doctor?.userId === session.user.id ||
    apt.facility?.userId === session.user.id
  if (!canView) notFound()

  const isPatientViewer = apt.clientId === session.user.id
  const isDoctorViewer = apt.doctor?.userId === session.user.id
  const isFacilityViewer = apt.facility?.userId === session.user.id
  const clientProfileId = apt.client.clientProfile?.id
  const [labOrders, records, referrals, relatedAppointments] = await Promise.all([
    clientProfileId
      ? prisma.labOrder.findMany({
          where: {
            clientId: clientProfileId,
            OR: [
              { appointmentId: apt.id },
              // Unlinked orders from the same doctor belong to this care path.
              ...(apt.doctorId ? [{ appointmentId: null, doctorId: apt.doctorId }] : []),
            ],
          },
          orderBy: { createdAt: 'desc' },
          include: {
            facility: { select: { name: true } },
            resultRecord: { select: { id: true, title: true, fileUrl: true } },
          },
        })
      : Promise.resolve([]),
    clientProfileId && (isPatientViewer || isDoctorViewer)
      ? prisma.medicalRecord.findMany({
          where: {
            clientId: clientProfileId,
            deletedAt: null,
            OR: [
              { appointmentId: apt.id },
              ...(apt.doctorId ? [{ appointmentId: null, doctorId: apt.doctorId }] : []),
            ],
            // Doctor sees own records plus shared, unexpired ones (existing rule).
            ...(isDoctorViewer && !isPatientViewer
              ? {
                  AND: [
                    {
                      OR: [
                        { doctorId: apt.doctorId },
                        {
                          isShared: true,
                          OR: [{ sharedUntil: null }, { sharedUntil: { gt: new Date() } }],
                        },
                      ],
                    },
                  ],
                }
              : {}),
          },
          orderBy: { createdAt: 'desc' },
          select: {
            id: true,
            type: true,
            title: true,
            description: true,
            fileUrl: true,
            createdAt: true,
          },
        })
      : Promise.resolve([]),
    // Patient sees a consent request / summary only (no internal notes are
    // selected at all); activation waits for their explicit approval.
    prisma.referral.findMany({
      where: {
        OR: [
          { appointmentId: apt.id },
          ...(apt.doctorId
            ? [{ appointmentId: null, clientId: apt.clientId, fromDoctorId: apt.doctorId }]
            : []),
        ],
      },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        reason: true,
        status: true,
        patientConsentStatus: true,
        patientConsentAt: true,
        isPaidReferral: true,
        coveredFeeAmount: true,
        patientFeeAmount: true,
        receiverConsentStatus: true,
        createdAt: true,
        toDoctor: { select: { firstName: true, lastName: true, specialization: true } },
        toFacility: { select: { name: true } },
      },
    }),
    // Same patient with same doctor/facility: consultation -> labs -> surgery
    // are separate appointments, link their case files instead of splitting.
    prisma.appointment.findMany({
      where: {
        id: { not: apt.id },
        clientId: apt.clientId,
        deletedAt: null,
        OR: [
          ...(apt.doctorId ? [{ doctorId: apt.doctorId }] : []),
          ...(apt.facilityId ? [{ facilityId: apt.facilityId }] : []),
        ],
      },
      orderBy: { scheduledAt: 'desc' },
      take: 10,
      select: { id: true, scheduledAt: true, status: true, purpose: true, procedureName: true },
    }),
  ])

  const patientName = apt.client.clientProfile
    ? `${apt.client.clientProfile.firstName} ${apt.client.clientProfile.lastName}`
    : apt.client.piUsername ?? '—'
  const doctorName = apt.doctor ? `${apt.doctor.firstName} ${apt.doctor.lastName}` : undefined
  const hasSurgery =
    apt.purpose === 'SURGERY' || Boolean(apt.procedureName) || apt.travelStatus !== 'NOT_REQUIRED'

  return (
    <DashboardShell>
      <div className="max-w-4xl mx-auto px-4 sm:px-6 py-10 space-y-4">
        <header>
          <Link
            href="/dashboard/client/appointments"
            className="text-xs text-emerald-400 hover:underline"
          >
            ← {t('back')}
          </Link>
          <h1 className="mt-2 text-2xl font-bold text-white">📁 {t('title')}</h1>
          <p className="mt-1 text-sm text-slate-400">{t('subtitle')}</p>
        </header>

        <Section title={t('appointment')}>
          <Row label={t('patient')} value={patientName} />
          <Row
            label={t('doctor')}
            value={doctorName ? `${doctorName}${apt.doctor?.specialization ? ` · ${apt.doctor.specialization}` : ''}` : undefined}
          />
          <Row label={t('facility')} value={apt.facility?.name} />
          <Row label={t('date')} value={fmtDate(apt.scheduledAt)} />
          <Row label={t('status')} value={tStatus(apt.status)} />
          <Row label={t('purpose')} value={apt.purpose} />
          <Row label={t('reason')} value={apt.reason ?? undefined} />
          <Row label={t('doctorNotes')} value={apt.doctorNotes ?? undefined} />
        </Section>

        <Section title={t('labOrders')}>
          {labOrders.length === 0 ? (
            <p className="text-sm text-slate-500">{t('noLabOrders')}</p>
          ) : (
            <ul className="space-y-3">
              {labOrders.map((order: any) => (
                <li
                  key={order.id}
                  className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm font-medium text-slate-200" dir="ltr">
                      {order.orderCode}
                    </span>
                    <span className="text-xs px-2.5 py-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 text-emerald-300">
                      {tLabStatus(order.status)}
                    </span>
                  </div>
                  <Row label={t('tests')} value={order.tests.join('، ')} />
                  <Row label={t('facility')} value={order.facility?.name} />
                  <Row label={t('date')} value={fmtDate(order.createdAt)} />
                  {order.resultRecord && (
                    <div className="mt-2 flex items-center justify-between gap-3 text-sm">
                      <span className="text-slate-400">
                        {t('result')}: {order.resultRecord.title}
                      </span>
                      {order.resultRecord.fileUrl && (
                        <a
                          href={order.resultRecord.fileUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="text-emerald-400 hover:underline shrink-0"
                        >
                          {t('viewResult')}
                        </a>
                      )}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Section>

        <Section
          title={t('prescriptions')}
          action={
            isDoctorViewer && canManagePrescription(apt.status) ? (
              <Link
                href={prescriptionHref(apt.id, 'case')}
                className="px-3 py-1.5 bg-purple-500/20 hover:bg-purple-500/30 border border-purple-500/30 text-purple-300 rounded-lg text-xs font-medium transition-all"
              >
                {records.some((r: any) => r.type === 'PRESCRIPTION' || r.type === 'DIAGNOSIS') ? tRx('editRxBtn') : tRx('issueRxBtn')}
              </Link>
            ) : undefined
          }
        >
          {records.length === 0 ? (
            <p className="text-sm text-slate-500">{t('noRecords')}</p>
          ) : (
            <ul className="space-y-3">
              {records.map((record: any) => (
                <li
                  key={record.id}
                  className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm font-medium text-slate-200">{record.title}</span>
                    <span className="text-xs px-2.5 py-1 rounded-full border border-purple-500/30 bg-purple-500/10 text-purple-300">
                      {tRecordType(record.type)}
                    </span>
                  </div>
                  {record.description && (
                    <p className="mt-1.5 text-sm text-slate-400 whitespace-pre-wrap">
                      {record.description}
                    </p>
                  )}
                  <div className="mt-2 flex items-center justify-between gap-3 text-xs text-slate-500">
                    <span>{fmtDate(record.createdAt)}</span>
                    {record.fileUrl && (
                      <a
                        href={record.fileUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="text-emerald-400 hover:underline"
                      >
                        {t('viewResult')}
                      </a>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Section>

        {hasSurgery && (
          <Section title={t('surgery')}>
            <Row label={t('procedure')} value={apt.procedureName ?? undefined} />
            <Row
              label={t('destination')}
              value={
                [apt.surgeryCity, apt.surgeryCountry].filter(Boolean).join('، ') || undefined
              }
            />
            <Row label={t('facility')} value={apt.hospitalDepartment ?? undefined} />
            <Row label={t('status')} value={tTravel(apt.travelStatus)} />
            <Row
              label={t('stayDays')}
              value={apt.estimatedStayDays ? String(apt.estimatedStayDays) : undefined}
            />
            <Row
              label={t('date')}
              value={apt.travelArrivalDate ? fmtDate(apt.travelArrivalDate) : undefined}
            />
          </Section>
        )}

        <Section title={t('referrals')}>
          {referrals.length === 0 ? (
            <p className="text-sm text-slate-500">{t('noReferrals')}</p>
          ) : (
            <ul className="space-y-3">
              {referrals.map((referral: any) => (
                <li
                  key={referral.id}
                  className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm font-medium text-slate-200">
                      {referral.toDoctor
                        ? `${referral.toDoctor.firstName} ${referral.toDoctor.lastName}`
                        : referral.toFacility?.name ?? '—'}
                    </span>
                    <span className="text-xs px-2.5 py-1 rounded-full border border-sky-500/30 bg-sky-500/10 text-sky-300">
                      {tRefStatus(referral.status)}
                    </span>
                  </div>
                  <Row
                    label={t('specialization')}
                    value={referral.toDoctor?.specialization ?? undefined}
                  />
                  <Row label={t('reason')} value={referral.reason} />
                  <Row
                    label={t('referralType')}
                    value={
                      referral.isPaidReferral
                        ? t('paidReferral')
                        : `${t('unpaidTransfer')}${referral.patientFeeAmount ? ` · ${Number(referral.patientFeeAmount)} π` : ''}`
                    }
                  />
                  <Row label={t('date')} value={fmtDate(referral.createdAt)} />
                  {isPatientViewer &&
                    referral.patientConsentStatus === 'APPROVED' &&
                    referral.receiverConsentStatus === 'PENDING' && (
                      <p className="mt-2 text-sm text-amber-300">{t('awaitingReceiver')}</p>
                    )}
                  {isPatientViewer && referral.patientConsentStatus === 'PENDING' && (
                    <ReferralConsentActions referralId={referral.id} />
                  )}
                  {isPatientViewer && referral.patientConsentStatus === 'APPROVED' && (
                    <Row
                      label={t('consentApproved')}
                      value={
                        referral.patientConsentAt
                          ? fmtDate(new Date(referral.patientConsentAt))
                          : undefined
                      }
                    />
                  )}
                  {isPatientViewer && referral.patientConsentStatus === 'REJECTED' && (
                    <Row
                      label={t('consentRejected')}
                      value={
                        referral.patientConsentAt
                          ? fmtDate(new Date(referral.patientConsentAt))
                          : undefined
                      }
                    />
                  )}
                </li>
              ))}
            </ul>
          )}
        </Section>

        {relatedAppointments.length > 0 && (
          <Section title={t('relatedAppointments')}>
            <ul className="space-y-2">
              {relatedAppointments.map((rel: any) => (
                <li key={rel.id}>
                  <Link
                    href={`/dashboard/case/${rel.id}`}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/[0.07] bg-white/[0.02] px-4 py-3 text-sm hover:border-emerald-500/40 transition-all"
                  >
                    <span className="text-slate-200">
                      {rel.procedureName ?? rel.purpose} · {tStatus(rel.status)}
                    </span>
                    <span className="text-xs text-slate-500">{fmtDate(rel.scheduledAt)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </Section>
        )}
      </div>
    </DashboardShell>
  )
}
