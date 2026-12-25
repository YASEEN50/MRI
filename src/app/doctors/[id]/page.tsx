// src/app/doctors/[id]/page.tsx
import { notFound } from 'next/navigation'
import { getLocale, getTranslations } from 'next-intl/server'
import { getLocaleMeta } from '@/i18n/locales'
import Navbar from '@/components/common/Navbar'
import AppointmentForm from '@/components/appointments/AppointmentForm'
import Link from 'next/link'
import Image from 'next/image'
import { prisma } from '@/lib/prisma'
import { doctorProfilePublicWhere, expireStalePremios } from '@/lib/premio/active-premio'
import { getDoctorPremioTierByProfileId } from '@/lib/premio/list-doctors'
import PremioBadge from '@/components/premio/PremioBadge'
import FollowButton from '@/components/follows/FollowButton'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { getFollowState } from '@/lib/follows/service'

const LANGUAGE_LABELS: Record<string, string> = {
  ar: 'العربية', en: 'English', fr: 'Français',
  ur: 'اردو', hi: 'हिन्दी', tr: 'Türkçe',
  de: 'Deutsch', es: 'Español', ru: 'Русский', zh: '中文',
}

const STAR = (filled: boolean) => (
  <svg className={`w-4 h-4 ${filled ? 'text-amber-400' : 'text-slate-700'}`} fill="currentColor" viewBox="0 0 20 20">
    <path d="M9.049 2.927c.3-.921 1.603-.921 1.902 0l1.07 3.292a1 1 0 00.95.69h3.462c.969 0 1.371 1.24.588 1.81l-2.8 2.034a1 1 0 00-.364 1.118l1.07 3.292c.3.921-.755 1.688-1.54 1.118l-2.8-2.034a1 1 0 00-1.175 0l-2.8 2.034c-.784.57-1.838-.197-1.539-1.118l1.07-3.292a1 1 0 00-.364-1.118L2.98 8.72c-.783-.57-.38-1.81.588-1.81h3.461a1 1 0 00.951-.69l1.07-3.292z"/>
  </svg>
)

export default async function DoctorPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const rawLocale = await getLocale()
  const { code: locale, dir, dateLocale } = getLocaleMeta(rawLocale)
  const t = await getTranslations('doctorDetail')
  const tDays = await getTranslations('dashboard.days')
  const tHome = await getTranslations('home')
  const arrow = dir === 'rtl' ? '←' : '→'
  const listSep = locale === 'ar' ? '، ' : ', '

  await expireStalePremios()

  const session = await getServerSession(authOptions)
  let doctor = await prisma.doctorProfile.findFirst({
    where: doctorProfilePublicWhere({ id }),
    include: {
      credentials: { where: { deletedAt: null }, orderBy: { year: 'desc' } },
      reviews: {
        where: { isVisible: true, deletedAt: null },
        take: 6, orderBy: { createdAt: 'desc' },
        include: { client: { include: { clientProfile: { select: { firstName: true, lastName: true } } } } },
      },
      publications: {
        where: { status: 'PUBLISHED', deletedAt: null },
        take: 3, orderBy: { publishedAt: 'desc' },
        select: { id: true, title: true, type: true, viewCount: true, publishedAt: true },
      },
      availability: { where: { isActive: true }, orderBy: { dayOfWeek: 'asc' } },
    },
  })

  let isOwnerSelfPreview = false
  if (!doctor && session?.user?.id) {
    const dbUser = await prisma.user.findFirst({
      where: { id: session.user.id, deletedAt: null, isActive: true },
      select: { id: true, role: true },
    })
    if (dbUser?.role === 'OWNER') {
      doctor = await prisma.doctorProfile.findFirst({
        where: { id, userId: dbUser.id, deletedAt: null },
        include: {
          credentials: { where: { deletedAt: null }, orderBy: { year: 'desc' } },
          reviews: {
            where: { isVisible: true, deletedAt: null },
            take: 6, orderBy: { createdAt: 'desc' },
            include: { client: { include: { clientProfile: { select: { firstName: true, lastName: true } } } } },
          },
          publications: {
            where: { status: 'PUBLISHED', deletedAt: null },
            take: 3, orderBy: { publishedAt: 'desc' },
            select: { id: true, title: true, type: true, viewCount: true, publishedAt: true },
          },
          availability: { where: { isActive: true }, orderBy: { dayOfWeek: 'asc' } },
        },
      })
      if (doctor) isOwnerSelfPreview = true
    }
  }

  if (!doctor) notFound()

  const premioTier = await getDoctorPremioTierByProfileId(id)
  const viewerUserId = session?.user?.id ?? null
  const followState = await getFollowState({
    viewerUserId,
    targetType: 'DOCTOR',
    targetId: doctor.id,
    targetOwnerUserId: doctor.userId,
  })
  const rating    = Number(doctor.averageRating)
  const fee       = doctor.consultationFee ? Number(doctor.consultationFee) : null
  const initials  = `${doctor.firstName[0]}${doctor.lastName?.[0] ?? ''}`

  const ratingDist = [5,4,3,2,1].map((s: any) => ({
    star: s,
    count: doctor.reviews.filter((r: any) => r.rating === s).length,
    pct: doctor.reviews.length > 0
      ? Math.round((doctor.reviews.filter((r: any) => r.rating === s).length / doctor.reviews.length) * 100)
      : 0,
  }))

  const paymentPolicyKey = (doctor.paymentPolicy ?? 'PAY_ON_SERVICE') as
    | 'PAY_BEFORE_BOOKING'
    | 'DEPOSIT_AND_PAY_LATER'
    | 'PAY_ON_SERVICE'

  return (
    <div className="min-h-screen bg-background flex flex-col" dir={dir}>
      <Navbar locale={locale} />

      {isOwnerSelfPreview && (
        <div className="max-w-6xl mx-auto px-4 sm:px-6 pt-4 w-full">
          <div className="rounded-xl px-4 py-2.5 bg-purple-500/15 border border-purple-400/30 text-purple-200 text-xs font-medium">
            {t('ownerPreviewNotice')}
          </div>
        </div>
      )}

      {/* Hero Banner */}
      <div className="relative overflow-hidden mpi-hero-glow border-b border-medical/25">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 sm:py-10 relative animate-fade-in"><div className="mpi-hero-panel p-5 sm:p-8">
          <div className="flex flex-col sm:flex-row items-start gap-6">
            <div className="relative flex-shrink-0">
              <div className="w-28 h-28 sm:w-36 sm:h-36 rounded-[2rem] overflow-hidden flex items-center justify-center text-4xl font-bold bg-gradient-to-br from-medical/35 to-pi/20 border-2 border-medical/50 shadow-glow">
                {doctor.avatarUrl
                  ? <Image src={doctor.avatarUrl} alt={doctor.firstName} width={144} height={144} unoptimized className="w-full h-full object-cover" />
                  : <span className="text-accent">{initials}</span>
                }
              </div>
              <div className="absolute -bottom-2 -start-2 w-8 h-8 rounded-full flex items-center justify-center text-sm bg-success border-2 border-background">
                ✓
              </div>
            </div>

            <div className="flex-1">
              <div className="flex flex-wrap items-center gap-2 mb-2">
                <span className="mpi-trust-badge">
                  {t('verifiedBadge')}
                </span>
                <PremioBadge tier={premioTier} size="md" />
                {doctor.piKycVerified && (
                  <span className="text-xs px-2.5 py-1 rounded-full bg-accent/10 text-accent border border-accent/25">
                    🟣 Pi KYC
                  </span>
                )}
              </div>

              <h1 className="text-3xl sm:text-4xl font-extrabold text-white mb-1">
                {t('doctorPrefix')} {doctor.firstName} {doctor.lastName}
              </h1>
              <p className="text-lg mb-2 text-medical-light font-bold">{doctor.specialization}</p>
              {doctor.acceptsInstantConsult && doctor.isOnlineForInstant && (
                <span className="mpi-trust-badge mb-3"><span className="w-2 h-2 rounded-full bg-medical animate-pulse-soft" />{tHome('on_duty_now')}</span>
              )}
              {doctor.subSpecialization && (
                <p className="text-slate-400 text-sm mb-3">{doctor.subSpecialization}</p>
              )}

              {/* Stats Row */}
              <div className="flex flex-wrap items-center gap-4 mb-4">
                <div className="flex items-center gap-1.5">
                  <div className="flex">{[1,2,3,4,5].map((s: any) => <span key={s}>{STAR(s <= Math.round(rating))}</span>)}</div>
                  <span className="text-white font-bold">{rating.toFixed(1)}</span>
                  <span className="text-slate-500 text-sm">({t('reviewsCount', { count: doctor.totalReviews })})</span>
                </div>
                <span className="text-slate-600">·</span>
                <span className="text-slate-300 text-sm">{t('yearsExp', { count: doctor.yearsOfExperience })}</span>
                {doctor.city && (
                  <>
                    <span className="text-slate-600">·</span>
                    <span className="text-slate-400 text-sm">📍 {doctor.city}</span>
                  </>
                )}
                <span className="text-slate-600">·</span>
                <span className="text-slate-400 text-sm">{t('appointmentsCount', { count: doctor.totalAppointments })}</span>
              </div>

              <div className="mb-4">
                <FollowButton
                  targetType="DOCTOR"
                  targetId={doctor.id}
                  initialFollowing={followState.following}
                  initialFollowerCount={followState.followerCount}
                  isAuthenticated={Boolean(viewerUserId)}
                  isSelf={followState.isSelf}
                />
              </div>

              {/* Languages */}
              {doctor.languages.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {doctor.languages.map((l: any) => (
                    <span key={l} className="text-xs px-2.5 py-1 rounded-lg bg-white/5 text-slate-400 border border-white/10">
                      🌐 {LANGUAGE_LABELS[l] ?? l}
                    </span>
                  ))}
                </div>
              )}
            </div>

            {/* Fee Badge */}
            {fee && (
              <div className="flex-shrink-0 text-center px-6 py-4 rounded-2xl hidden sm:block bg-pi/15 border border-pi/35">
                <p className="text-slate-400 text-xs mb-1">{t('consultationFee')}</p>
                <p className="text-3xl font-bold text-pi-light">{fee}</p>
                <p className="text-slate-400 text-xs mt-1">π Pi</p>
              </div>
            )}
          </div>

          <div className="mpi-stat-strip mt-6">
            <div><p className="mpi-stat-value">{rating.toFixed(1)} ★</p><p className="mpi-stat-label">{t('statsReviews')} ({doctor.totalReviews})</p></div>
            <div><p className="mpi-stat-value">+{doctor.yearsOfExperience}</p><p className="mpi-stat-label">{t('statsExperience')}</p></div>
            <div><p className="mpi-stat-value">{doctor.totalAppointments}</p><p className="mpi-stat-label">{t('statsAppointments')}</p></div>
          </div>

          <a href="#booking" className="mpi-pi-btn w-full mt-4 py-4 text-base sm:hidden">
            {t('bookWithPi')}{fee ? ` · ${fee} π` : ''}
          </a>
        </div>
        </div>
      </div>

      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8">
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">

          {/* Main Column */}
          <div className="lg:col-span-2 space-y-5">

            <div className="rounded-[1.75rem] p-6 mpi-card">
              <h2 className="mpi-section-title mb-4">🛡️ {t('trustTitle')}</h2>
              <div className="space-y-2.5">
                <div className="mpi-check-row"><span className="mpi-check-icon">✓</span><span>{t('trustCredentials')}</span></div>
                <div className="mpi-check-row"><span className="mpi-check-icon">✓</span><span>{t('trustLicense')} · {doctor.licenseNumber}</span></div>
                <div className="mpi-check-row"><span className="mpi-check-icon">✓</span><span>{t('trustFileConsent')}</span></div>
              </div>
            </div>

            {doctor.bio && (
              <div className="rounded-2xl p-6 mpi-card">
                <h2 className="mpi-section-title mb-3">
                  <span className="w-1 h-5 rounded-full inline-block bg-accent"></span>
                  {t('aboutTitle')}
                </h2>
                <p className="text-slate-300 leading-relaxed text-sm">{doctor.bio}</p>
              </div>
            )}

            {doctor.availability.length > 0 && (
              <div className="rounded-2xl p-6 mpi-card">
                <h2 className="mpi-section-title mb-4">
                  <span className="w-1 h-5 rounded-full inline-block bg-primary"></span>
                  {t('workingHoursTitle')}
                </h2>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {doctor.availability.map((a: any) => (
                    <div key={a.id} className="rounded-xl p-3 text-center bg-primary/10 border border-primary/20">
                      <p className="text-white text-sm font-medium mb-1">{tDays(a.dayOfWeek)}</p>
                      <p className="text-xs text-accent" dir="ltr">{a.startTime} - {a.endTime}</p>
                      <p className="text-slate-500 text-xs mt-0.5">{t('slotDuration', { minutes: a.slotMinutes })}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {doctor.credentials.length > 0 && (
              <div className="rounded-2xl p-6 mpi-card">
                <h2 className="mpi-section-title mb-4">
                  <span className="w-1 h-5 rounded-full inline-block bg-warning"></span>
                  {t('credentialsTitle')}
                </h2>
                <div className="space-y-3">
                  {doctor.credentials.map((c: any) => (
                    <div key={c.id} className="flex items-start gap-4 p-4 rounded-xl bg-warning/5 border border-warning/15">
                      <div className="w-10 h-10 rounded-xl flex items-center justify-center text-xl flex-shrink-0 bg-warning/15">
                        🎓
                      </div>
                      <div className="flex-1">
                        <p className="text-white font-medium">{c.title}</p>
                        <p className="text-slate-400 text-sm mt-0.5">{c.institution}</p>
                        <div className="flex items-center gap-3 mt-1">
                          <span className="text-slate-500 text-xs">📅 {c.year}</span>
                          <span className="text-slate-500 text-xs">🌍 {c.country}</span>
                          {c.isVerified && (
                            <span className="text-xs px-2 py-0.5 rounded-full bg-success/15 text-success">
                              {t('credentialVerified')}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {doctor.publications.length > 0 && (
              <div className="rounded-2xl p-6 mpi-card">
                <div className="flex items-center justify-between mb-4">
                  <h2 className="mpi-section-title">
                    <span className="w-1 h-5 rounded-full inline-block bg-secondary"></span>
                    {t('publicationsTitle')}
                  </h2>
                  <Link href="/publications" className="text-xs text-secondary-300 hover:text-secondary-200">
                    {t('viewAll')} {arrow}
                  </Link>
                </div>
                <div className="space-y-3">
                  {doctor.publications.map((p: any) => (
                    <Link key={p.id} href={`/publications/${p.id}`}
                      className="flex items-center gap-3 p-3 rounded-xl transition-all hover:bg-white/5 border border-white/5">
                      <span className="text-xl flex-shrink-0">
                        {p.type === 'RESEARCH' ? '🔬' : p.type === 'CASE_STUDY' ? '📊' : '📝'}
                      </span>
                      <div className="flex-1 min-w-0">
                        <p className="text-white text-sm font-medium truncate">{p.title}</p>
                        <p className="text-slate-500 text-xs mt-0.5">👁 {p.viewCount} · {p.publishedAt ? new Date(p.publishedAt).toLocaleDateString(dateLocale) : ''}</p>
                      </div>
                    </Link>
                  ))}
                </div>
              </div>
            )}

            {(doctor.reviews.length > 0 || doctor.totalReviews > 0) && (
              <div className="rounded-2xl p-6 mpi-card">
                <div className="flex items-center justify-between mb-5">
                  <h2 className="mpi-section-title">
                    <span className="w-1 h-5 rounded-full inline-block bg-warning"></span>
                    {t('patientReviewsTitle')}
                  </h2>
                  <Link href={`/doctors/${doctor.id}/reviews`} className="text-xs text-warning hover:text-amber-300">
                    {t('allReviewsLink', { count: doctor.totalReviews })} {arrow}
                  </Link>
                </div>

                <div className="flex flex-col sm:flex-row gap-6 mb-6 p-5 rounded-2xl bg-warning/5 border border-warning/10">
                  <div className="text-center">
                    <p className="text-5xl font-bold mb-1 text-warning">{rating.toFixed(1)}</p>
                    <div className="flex justify-center mb-1">
                      {[1,2,3,4,5].map((s: any) => <span key={s}>{STAR(s <= Math.round(rating))}</span>)}
                    </div>
                    <p className="text-slate-400 text-xs">{t('reviewsCount', { count: doctor.totalReviews })}</p>
                  </div>
                  <div className="flex-1 space-y-1.5">
                    {ratingDist.map((d: any) => (
                      <div key={d.star} className="flex items-center gap-2">
                        <span className="text-slate-400 text-xs w-4">{d.star}</span>
                        <span className="text-amber-400 text-xs">★</span>
                        <div className="flex-1 h-2 rounded-full overflow-hidden bg-white/10">
                          <div className="h-full rounded-full bg-warning" style={{width:`${d.pct}%`}} />
                        </div>
                        <span className="text-slate-500 text-xs w-6">{d.count}</span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="space-y-4">
                  {doctor.reviews.map((r: any) => (
                    <div key={r.id} className="pb-4 border-b border-white/5 last:border-0">
                      <div className="flex items-start gap-3">
                        <div className="w-9 h-9 rounded-full flex items-center justify-center text-sm font-bold flex-shrink-0 bg-success/15 text-success">
                          {r.client.clientProfile?.firstName?.[0] ?? t('patientInitial')}
                        </div>
                        <div className="flex-1">
                          <div className="flex items-center justify-between">
                            <p className="text-white text-sm font-medium">
                              {r.client.clientProfile
                                ? `${r.client.clientProfile.firstName} ${r.client.clientProfile.lastName}`
                                : t('anonymousPatient')}
                            </p>
                            <div className="flex">
                              {[1,2,3,4,5].map((s: any) => <span key={s}>{STAR(s <= r.rating)}</span>)}
                            </div>
                          </div>
                          {r.comment && (
                            <p className="text-slate-300 text-sm mt-1 leading-relaxed">{r.comment}</p>
                          )}
                          <p className="text-slate-600 text-xs mt-1.5">
                            {new Date(r.createdAt).toLocaleDateString(dateLocale)}
                          </p>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Sidebar */}
          <div className="lg:col-span-1 space-y-4">

            <div id="booking" className="rounded-2xl overflow-hidden scroll-mt-24 mpi-card">
              <div className="p-5 border-b border-pi/30 bg-gradient-to-br from-pi/25 to-medical/10">
                <h3 className="text-white font-bold text-lg mb-1">{t('bookAppointmentTitle')}</h3>
                {fee && (
                  <div className="flex items-baseline gap-1">
                    <span className="text-3xl font-extrabold text-pi-light">{fee}</span>
                    <span className="text-slate-400 text-sm">π</span>
                  </div>
                )}
                {doctor.paymentPolicy && (
                  <p className="text-slate-500 text-xs mt-1">
                    {t(`paymentPolicies.${paymentPolicyKey}`)}
                  </p>
                )}
              </div>
              <div className="p-5">
                <AppointmentForm
                  availability={doctor.availability}
                  doctorId={doctor.id}
                  doctorUserId={doctor.userId}
                  consultationFee={fee}
                  paymentPolicy={doctor.paymentPolicy as 'PAY_BEFORE_BOOKING' | 'DEPOSIT_AND_PAY_LATER' | 'PAY_ON_SERVICE'}
                  depositPercentage={Number(doctor.depositPercentage)}
                />
              </div>
            </div>

            <div className="rounded-2xl p-5 mpi-card">
              <h3 className="text-white font-semibold mb-3 text-sm">{t('contactTitle')}</h3>
              <div className="space-y-2.5">
                {doctor.city && (
                  <div className="flex items-center gap-2.5">
                    <span className="text-base">📍</span>
                    <span className="text-slate-300 text-sm">{[doctor.city, doctor.country].filter(Boolean).join(listSep)}</span>
                  </div>
                )}
                {(doctor as any).phone && (
                  <div className="flex items-center gap-2.5">
                    <span className="text-base">📞</span>
                    <span className="text-slate-300 text-sm" dir="ltr">{(doctor as any).phone}</span>
                  </div>
                )}
                <div className="flex items-center gap-2.5">
                  <span className="text-base">📄</span>
                  <span className="text-slate-400 text-xs">{t('licenseLabel', { license: doctor.licenseNumber })}</span>
                </div>
              </div>
            </div>

            <div className="rounded-2xl p-5 mpi-card">
              <h3 className="text-white font-semibold mb-3 text-sm">{t('statsTitle')}</h3>
              <div className="grid grid-cols-2 gap-3">
                {[
                  { label: t('statsExperience'),  value: doctor.yearsOfExperience, icon: '🏅' },
                  { label: t('statsAppointments'), value: doctor.totalAppointments, icon: '📅' },
                  { label: t('statsReviews'),       value: doctor.totalReviews,      icon: '⭐' },
                  { label: t('statsPublications'),  value: doctor.publications.length, icon: '📝' },
                ].map((s: any) => (
                  <div key={s.label} className="rounded-xl p-3 text-center bg-white/5">
                    <span className="text-xl block mb-1">{s.icon}</span>
                    <p className="text-white font-bold text-lg">{s.value}</p>
                    <p className="text-slate-500 text-xs">{s.label}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
