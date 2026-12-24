// src/app/facilities/[id]/page.tsx
import { notFound } from 'next/navigation'
import { getLocale, getTranslations } from 'next-intl/server'
import { getLocaleMeta } from '@/i18n/locales'
import Navbar from '@/components/common/Navbar'
import AppointmentForm from '@/components/appointments/AppointmentForm'
import Link from 'next/link'
import Image from 'next/image'
import { prisma } from '@/lib/prisma'
import FollowButton from '@/components/follows/FollowButton'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { getFollowState } from '@/lib/follows/service'

const FACILITY_TYPE_STYLE: Record<string, { icon: string; color: string }> = {
  HOSPITAL:             { icon: '🏥', color: '#3b82f6' },
  CLINIC:               { icon: '🏪', color: '#10b981' },
  MEDICAL_CENTER:       { icon: '⚕️', color: '#6366f1' },
  LABORATORY:           { icon: '🧪', color: '#f59e0b' },
  PHARMACY:             { icon: '💊', color: '#ec4899' },
  SCIENTIFIC_INSTITUTE: { icon: '🔬', color: '#8b5cf6' },
  UNIVERSITY:           { icon: '🎓', color: '#14b8a6' },
  MEDICAL_COLLEGE:      { icon: '📚', color: '#f97316' },
}

const STAR = (filled: boolean) => (
  <svg className={`w-4 h-4 ${filled ? 'text-amber-400' : 'text-slate-700'}`} fill="currentColor" viewBox="0 0 20 20">
    <path d="M9.049 2.927c.3-.921 1.603-.921 1.902 0l1.07 3.292a1 1 0 00.95.69h3.462c.969 0 1.371 1.24.588 1.81l-2.8 2.034a1 1 0 00-.364 1.118l1.07 3.292c.3.921-.755 1.688-1.54 1.118l-2.8-2.034a1 1 0 00-1.175 0l-2.8 2.034c-.784.57-1.838-.197-1.539-1.118l1.07-3.292a1 1 0 00-.364-1.118L2.98 8.72c-.783-.57-.38-1.81.588-1.81h3.461a1 1 0 00.951-.69l1.07-3.292z"/>
  </svg>
)

export default async function FacilityPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const rawLocale = await getLocale()
  const meta = getLocaleMeta(rawLocale)
  const locale = meta.code
  const t = await getTranslations('facilityDetail')
  const tFac = await getTranslations('facilities')
  const tDays = await getTranslations('dashboard.days')
  const arrow = meta.dir === 'rtl' ? '←' : '→'
  const listSep = locale === 'ar' ? '، ' : ', '

  const facility = await prisma.facilityProfile.findFirst({
    where: { id, deletedAt: null, approvalStatus: 'APPROVED' },
    include: {
      doctors: {
        where: { isActive: true },
        include: {
          doctor: {
            select: {
              id: true, firstName: true, lastName: true,
              specialization: true, averageRating: true,
              totalReviews: true, avatarUrl: true, yearsOfExperience: true,
            },
          },
        },
        take: 12,
      },
      reviews: {
        where: { isVisible: true, deletedAt: null },
        take: 6, orderBy: { createdAt: 'desc' },
        include: { client: { include: { clientProfile: { select: { firstName: true, lastName: true } } } } },
      },
      availability: { where: { isActive: true }, orderBy: { dayOfWeek: 'asc' } },
    },
  })

  if (!facility) notFound()

  const now = new Date()
  const [departments, onCallNow] = await Promise.all([
    prisma.facilityDepartment.findMany({
      where: { facilityId: id, isActive: true },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      select: { id: true, name: true, icon: true, floor: true, phone: true },
    }),
    prisma.onCallShift.findMany({
      where: {
        facilityId: id,
        isPublished: true,
        startsAt: { lte: now },
        endsAt: { gt: now },
      },
      include: {
        department: { select: { name: true, icon: true } },
        doctor: { select: { firstName: true, lastName: true, specialization: true } },
      },
      orderBy: { startsAt: 'asc' },
    }),
  ])

  const session = await getServerSession(authOptions)
  const viewerUserId = session?.user?.id ?? null
  const followState = await getFollowState({
    viewerUserId,
    targetType: 'FACILITY',
    targetId: facility.id,
    targetOwnerUserId: facility.userId,
  })

  const typeInfo  = FACILITY_TYPE_STYLE[facility.type] ?? { icon: '🏥', color: '#10b981' }
  const rating    = Number(facility.averageRating)

  const ratingDist = [5,4,3,2,1].map((s: any) => ({
    star: s,
    count: facility.reviews.filter((r: any) => r.rating === s).length,
    pct: facility.reviews.length > 0
      ? Math.round((facility.reviews.filter((r: any) => r.rating === s).length / facility.reviews.length) * 100) : 0,
  }))

  return (
    <div className="min-h-screen bg-background" dir={meta.dir}>
      <Navbar locale={locale} />

      {/* Hero */}
      <div className="relative overflow-hidden mpi-hero-glow border-b border-medical/25">

        {facility.coverUrl && (
          <div className="absolute inset-0 opacity-10">
            <Image src={facility.coverUrl} alt="" fill unoptimized className="object-cover" sizes="100vw" />
          </div>
        )}

        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 sm:py-10 relative"><div className="mpi-hero-panel p-5 sm:p-8">
          <div className="flex flex-col sm:flex-row items-start gap-6">
            <div className="relative flex-shrink-0">
              <div className="w-28 h-28 sm:w-36 sm:h-36 rounded-[2rem] overflow-hidden flex items-center justify-center bg-gradient-to-br from-medical/35 to-pi/20 border-2 border-medical/50 shadow-glow">
                {facility.logoUrl
                  ? <Image src={facility.logoUrl} alt={facility.name} width={144} height={144} unoptimized className="w-full h-full object-cover" />
                  : <span className="text-5xl">{typeInfo.icon}</span>
                }
              </div>
              <div className="absolute -bottom-2 -start-2 w-8 h-8 rounded-full flex items-center justify-center text-sm bg-medical border-2 border-background text-white font-extrabold">
                ✓
              </div>
            </div>

            <div className="flex-1">
              <div className="flex flex-wrap items-center gap-2 mb-2">
                <span className="mpi-trust-badge">
                  {typeInfo.icon} {tFac(`types.${facility.type}` as 'types.CLINIC')}
                </span>
                <span className="mpi-trust-badge">✓
                  {t('verifiedBadge')}
                </span>
              </div>

              <h1 className="text-3xl sm:text-4xl font-extrabold text-white mb-2">{facility.name}</h1>

              <div className="flex flex-wrap items-center gap-4 mb-3">
                <div className="flex items-center gap-1.5">
                  <div className="flex">{[1,2,3,4,5].map((s: any) => <span key={s}>{STAR(s <= Math.round(rating))}</span>)}</div>
                  <span className="text-white font-bold">{rating.toFixed(1)}</span>
                  <span className="text-slate-500 text-sm">({t('reviewsCount', { count: facility.totalReviews })})</span>
                </div>
                <span className="text-slate-600">·</span>
                <span className="text-slate-300 text-sm">
                  {t('doctorsCount', { count: facility.doctors.length })}
                </span>
                <span className="text-slate-600">·</span>
                <span className="text-slate-400 text-sm">📍 {facility.city}</span>
              </div>

              <p className="text-medical-mint text-sm font-bold mb-3">📍 {[facility.address, facility.city, facility.country].filter(Boolean).join(listSep)}</p>
              <div className="mb-4">
                <FollowButton
                  targetType="FACILITY"
                  targetId={facility.id}
                  initialFollowing={followState.following}
                  initialFollowerCount={followState.followerCount}
                  isAuthenticated={Boolean(viewerUserId)}
                  isSelf={followState.isSelf}
                />
              </div>

              <div className="flex flex-wrap gap-3">
                {facility.phone && (
                  <a href={`tel:${facility.phone}`}
                    className="flex items-center gap-1.5 text-sm px-3 py-1.5 rounded-lg transition-all"
                    style={{background:'rgba(255,255,255,0.06)',color:'#94a3b8',border:'1px solid rgba(255,255,255,0.1)'}}>
                    📞 <span dir="ltr">{facility.phone}</span>
                  </a>
                )}
                {facility.email && (
                  <a href={`mailto:${facility.email}`}
                    className="flex items-center gap-1.5 text-sm px-3 py-1.5 rounded-lg transition-all"
                    style={{background:'rgba(255,255,255,0.06)',color:'#94a3b8',border:'1px solid rgba(255,255,255,0.1)'}}>
                    ✉️ <span dir="ltr">{facility.email}</span>
                  </a>
                )}
                {facility.website && (
                  <a href={facility.website} target="_blank" rel="noreferrer"
                    className="flex items-center gap-1.5 text-sm px-3 py-1.5 rounded-lg transition-all"
                    style={{background:'rgba(255,255,255,0.06)',color:'#94a3b8',border:'1px solid rgba(255,255,255,0.1)'}}>
                    🌐 {t('website')}
                  </a>
                )}
              </div>
            </div>
          </div>

          <div className="mpi-stat-strip mt-6">
            <div><p className="mpi-stat-value">{rating.toFixed(1)} ★</p><p className="mpi-stat-label">{t('statsReviews')} ({facility.totalReviews})</p></div>
            <div><p className="mpi-stat-value">{facility.doctors.length}</p><p className="mpi-stat-label">{t('statsDoctors')}</p></div>
            <div><p className="mpi-stat-value">{departments.length}</p><p className="mpi-stat-label">{t('statsDepartments')}</p></div>
          </div>

          <a href="#facility-booking" className="mpi-pi-btn w-full mt-4 py-4 text-base sm:hidden">{t('bookWithPi')}</a>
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
                <div className="mpi-check-row"><span className="mpi-check-icon">✓</span><span>{t('trustLicense')} · {facility.licenseNumber}</span></div>
                <div className="mpi-check-row"><span className="mpi-check-icon">✓</span><span>{t('trustPremises')}</span></div>
                <div className="mpi-check-row"><span className="mpi-check-icon">✓</span><span>{t('trustStaff')}</span></div>
                <div className="mpi-check-row"><span className="mpi-check-icon">✓</span><span>{t('trustPiPrices')}</span></div>
              </div>
            </div>

            {facility.description && (
              <div className="rounded-[1.75rem] p-6 mpi-card">
                <h2 className="mpi-section-title mb-3">
                  <span className="w-1.5 h-6 rounded-full inline-block bg-medical"></span>
                  {t('aboutTitle')}
                </h2>
                <p className="text-slate-300 leading-relaxed text-sm">{facility.description}</p>
              </div>
            )}

            {facility.availability.length > 0 && (
              <div className="rounded-[1.75rem] p-6 mpi-card">
                <h2 className="mpi-section-title mb-4">
                  <span className="w-1 h-5 rounded-full inline-block" style={{background:'#0e7c86'}}></span>
                  {t('workingHoursTitle')}
                </h2>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {facility.availability.map((a: any) => (
                    <div key={a.id} className="rounded-xl p-3 text-center"
                      style={{background:'rgba(59,130,246,0.08)',border:'1px solid rgba(59,130,246,0.15)'}}>
                      <p className="text-white text-sm font-medium mb-1">{tDays(a.dayOfWeek)}</p>
                      <p className="text-xs" style={{color:'#34c79a'}} dir="ltr">{a.startTime} - {a.endTime}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {(onCallNow.length > 0 || departments.length > 0) && (
              <div className="rounded-[1.75rem] p-6 mpi-card">
                <h2 className="mpi-section-title mb-4">
                  <span className="w-1 h-5 rounded-full inline-block" style={{background:'#f43f5e'}}></span>
                  {t('departmentsOnCallTitle')}
                </h2>

                {onCallNow.length > 0 && (
                  <div className="mb-4 space-y-2">
                    <p className="text-rose-400 text-xs font-medium">{t('onCallNow')}</p>
                    {onCallNow.map((s) => (
                      <div key={s.id} className="rounded-xl p-3 flex items-center justify-between gap-3"
                        style={{background:'rgba(244,63,94,0.08)',border:'1px solid rgba(244,63,94,0.2)'}}>
                        <div>
                          <p className="text-white text-sm font-medium">
                            {s.department.icon} {s.department.name}
                          </p>
                          <p className="text-slate-300 text-sm">
                            {t('doctorPrefix')} {s.doctor.firstName} {s.doctor.lastName} · {s.doctor.specialization}
                          </p>
                          <p className="text-slate-500 text-xs">
                            {['MORNING', 'EVENING', 'NIGHT', 'FULL_DAY'].includes(s.shiftType)
                              ? t(`shifts.${s.shiftType}`)
                              : s.shiftType}
                          </p>
                        </div>
                        <Link href={`/doctors/${s.doctorId}`}
                          className="text-xs px-3 py-1.5 rounded-lg shrink-0"
                          style={{background:'rgba(255,255,255,0.08)',color:'#fda4af'}}>
                          {t('viewProfile')}
                        </Link>
                      </div>
                    ))}
                  </div>
                )}

                {departments.length > 0 && (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {departments.map((d) => (
                      <div key={d.id} className="rounded-xl p-3 text-center"
                        style={{background:'rgba(255,255,255,0.04)',border:'1px solid rgba(255,255,255,0.08)'}}>
                        <span className="text-xl">{d.icon ?? '🏥'}</span>
                        <p className="text-white text-sm font-medium mt-1">{d.name}</p>
                        {d.floor && <p className="text-slate-500 text-xs">{t('floorLabel', { floor: d.floor })}</p>}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {facility.doctors.length > 0 && (
              <div className="rounded-[1.75rem] p-6 mpi-card">
                <h2 className="mpi-section-title mb-4">
                  <span className="w-1 h-5 rounded-full inline-block" style={{background:'#10b981'}}></span>
                  {t('medicalStaffTitle', { count: facility.doctors.length })}
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {facility.doctors.map((df: any) => (
                    <Link key={df.doctorId} href={`/doctors/${df.doctor.id}`}
                      className="flex items-center gap-3 p-4 rounded-xl transition-all hover:bg-white/5 group"
                      style={{background:'rgba(255,255,255,0.03)',border:'1px solid rgba(255,255,255,0.07)'}}>
                      <div className="w-12 h-12 rounded-xl overflow-hidden flex items-center justify-center font-bold flex-shrink-0"
                        style={{background:'rgba(16,185,129,0.15)',color:'#34d399'}}>
                        {df.doctor.avatarUrl
                          ? <Image src={df.doctor.avatarUrl} alt="" width={48} height={48} unoptimized className="w-full h-full object-cover" />
                          : df.doctor.firstName[0]
                        }
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-white text-sm font-medium truncate group-hover:text-emerald-400 transition-colors">
                          {t('doctorPrefix')} {df.doctor.firstName} {df.doctor.lastName}
                        </p>
                        <p className="text-slate-400 text-xs truncate">{df.doctor.specialization}</p>
                        <div className="flex items-center gap-2 mt-0.5">
                          <span className="text-amber-400 text-xs">⭐ {Number(df.doctor.averageRating).toFixed(1)}</span>
                          <span className="text-slate-600 text-xs">·</span>
                          <span className="text-slate-500 text-xs">{t('yearsExp', { count: df.doctor.yearsOfExperience })}</span>
                        </div>
                      </div>
                      <span className="text-slate-600 group-hover:text-slate-400 transition-colors text-sm">{arrow}</span>
                    </Link>
                  ))}
                </div>
              </div>
            )}

            {facility.reviews.length > 0 && (
              <div className="rounded-[1.75rem] p-6 mpi-card">
                <h2 className="mpi-section-title mb-5">
                  <span className="w-1 h-5 rounded-full inline-block" style={{background:'#f59e0b'}}></span>
                  {t('patientReviewsTitle')}
                </h2>

                <div className="flex flex-col sm:flex-row gap-6 mb-6 p-5 rounded-2xl"
                  style={{background:'rgba(245,158,11,0.05)',border:'1px solid rgba(245,158,11,0.1)'}}>
                  <div className="text-center">
                    <p className="text-5xl font-bold mb-1" style={{color:'#fbbf24'}}>{rating.toFixed(1)}</p>
                    <div className="flex justify-center mb-1">
                      {[1,2,3,4,5].map((s: any) => <span key={s}>{STAR(s <= Math.round(rating))}</span>)}
                    </div>
                    <p className="text-slate-400 text-xs">{t('reviewsCount', { count: facility.totalReviews })}</p>
                  </div>
                  <div className="flex-1 space-y-1.5">
                    {ratingDist.map((d: any) => (
                      <div key={d.star} className="flex items-center gap-2">
                        <span className="text-slate-400 text-xs w-4">{d.star}</span>
                        <span className="text-amber-400 text-xs">★</span>
                        <div className="flex-1 h-2 rounded-full overflow-hidden" style={{background:'rgba(255,255,255,0.08)'}}>
                          <div className="h-full rounded-full" style={{width:`${d.pct}%`,background:'#fbbf24'}} />
                        </div>
                        <span className="text-slate-500 text-xs w-6">{d.count}</span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="space-y-4">
                  {facility.reviews.map((r: any) => (
                    <div key={r.id} className="pb-4 border-b last:border-0" style={{borderColor:'rgba(255,255,255,0.06)'}}>
                      <div className="flex items-start gap-3">
                        <div className="w-9 h-9 rounded-full flex items-center justify-center text-sm font-bold flex-shrink-0 bg-medical/15 text-medical-light">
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
                          {r.comment && <p className="text-slate-300 text-sm mt-1">{r.comment}</p>}
                          <p className="text-slate-600 text-xs mt-1.5">
                            {new Date(r.createdAt).toLocaleDateString(meta.dateLocale)}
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

            <div id="facility-booking" className="rounded-[1.75rem] overflow-hidden mpi-card scroll-mt-24">
              <div className="p-5 border-b border-pi/30 bg-gradient-to-br from-pi/25 to-medical/10">
                <h3 className="text-white font-bold text-lg">{t('bookAppointmentTitle')}</h3>
                <p className="text-slate-400 text-sm mt-0.5">{facility.name}</p>
              </div>
              <div className="p-5">
                <AppointmentForm availability={facility.availability} facilityId={facility.id} facilityUserId={facility.userId} />
              </div>
            </div>

            <div className="rounded-[1.75rem] p-5 mpi-card">
              <h3 className="text-white font-semibold mb-3 text-sm">{t('facilityInfoTitle')}</h3>
              <div className="space-y-3">
                <div className="flex items-start gap-2.5">
                  <span className="text-base flex-shrink-0 mt-0.5">📍</span>
                  <p className="text-slate-300 text-sm">{[facility.address, facility.city].filter(Boolean).join(listSep)}</p>
                </div>
                {facility.phone && (
                  <div className="flex items-center gap-2.5">
                    <span className="text-base">📞</span>
                    <a href={`tel:${facility.phone}`} className="text-sm hover:text-white transition-colors"
                      style={{color:'#34c79a'}} dir="ltr">{facility.phone}</a>
                  </div>
                )}
                {facility.email && (
                  <div className="flex items-center gap-2.5">
                    <span className="text-base">✉️</span>
                    <a href={`mailto:${facility.email}`} className="text-sm hover:text-white transition-colors"
                      style={{color:'#34c79a'}} dir="ltr">{facility.email}</a>
                  </div>
                )}
                {facility.website && (
                  <div className="flex items-center gap-2.5">
                    <span className="text-base">🌐</span>
                    <a href={facility.website} target="_blank" rel="noreferrer"
                      className="text-sm hover:text-white transition-colors" style={{color:'#34c79a'}} dir="ltr">
                      {facility.website.replace(/^https?:\/\//, '')}
                    </a>
                  </div>
                )}
                <div className="flex items-center gap-2.5">
                  <span className="text-base">🪪</span>
                  <span className="text-slate-400 text-xs">{t('licenseLabel', { license: facility.licenseNumber })}</span>
                </div>
              </div>
            </div>

            <div className="rounded-[1.75rem] p-5 mpi-card">
              <h3 className="text-white font-semibold mb-3 text-sm">{t('statsTitle')}</h3>
              <div className="grid grid-cols-2 gap-3">
                {[
                  { label: t('statsDoctors'),  value: facility.doctors.length,   icon: '👨‍⚕️' },
                  { label: t('statsReviews'),  value: facility.totalReviews,     icon: '⭐' },
                ].map((s: any) => (
                  <div key={s.label} className="rounded-xl p-3 text-center"
                    style={{background:'rgba(255,255,255,0.04)'}}>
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
