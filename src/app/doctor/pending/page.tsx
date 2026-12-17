'use client'
// src/app/doctor/pending/page.tsx
import { useSession } from 'next-auth/react'
import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import Navbar from '@/components/common/Navbar'
import { useAppLocale } from '@/hooks/useAppLocale'

export default function DoctorPendingPage() {
  const { data: session, status } = useSession()
  const { locale, dir } = useAppLocale()
  const t = useTranslations('pendingPages.doctor')
  const router = useRouter()
  const [verifyStatus, setVerifyStatus] = useState<string>('UNVERIFIED')
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    if (status === 'unauthenticated') {
      router.push('/login')
      return
    }
    if (status === 'authenticated') {
      if (session?.user?.role !== 'DOCTOR') {
        router.push('/')
        return
      }
      if (session?.user?.approvalStatus === 'APPROVED') {
        router.push('/dashboard/doctor/schedule')
        return
      }

      fetch('/api/doctor/verification-status')
        .then((r) => r.json())
        .then((d) => {
          if (d.data?.verificationStatus) setVerifyStatus(d.data.verificationStatus)
        })
        .catch(() => {})
        .finally(() => setLoading(false))
    }
  }, [status, session, router])

  if (status === 'loading' || loading)
    return (
      <div className="min-h-screen flex items-center justify-center" style={{ background: '#080c14' }}>
        <div className="animate-spin w-8 h-8 border-2 border-emerald-500 border-t-transparent rounded-full" />
      </div>
    )

  const isRejected = session?.user?.approvalStatus === 'REJECTED'
  const hasUploaded = ['AI_APPROVED', 'ADMIN_REVIEW', 'APPROVED', 'REJECTED_BY_ADMIN'].includes(
    verifyStatus,
  )
  const isUnverified = verifyStatus === 'UNVERIFIED'

  const progressSteps = [
    { key: 'account', label: t('stepAccountCreated'), done: true, icon: '✅' },
    { key: 'basic', label: t('stepBasicInfo'), done: true, icon: '✅' },
    {
      key: 'docs',
      label: t('stepDocsUpload'),
      done: hasUploaded,
      icon: hasUploaded ? '✅' : '⏳',
    },
    { key: 'review', label: t('stepHumanReview'), done: false, icon: '👨‍💼' },
    { key: 'approval', label: t('stepApproval'), done: false, icon: '🏆' },
  ]

  const requiredDocs = [
    { key: 'degree', text: t('docDegree') },
    { key: 'license', text: t('docLicense') },
    { key: 'dataflow', text: t('docDataflow') },
    { key: 'id', text: t('docId') },
    { key: 'selfie', text: t('docSelfie') },
  ]

  return (
    <div className="min-h-screen" style={{ background: '#080c14' }} dir={dir}>
      <Navbar locale={locale} />
      <div className="max-w-lg mx-auto px-4 py-16">
        {isRejected ? (
          <div
            className="rounded-2xl p-8 text-center"
            style={{
              background: 'rgba(239,68,68,0.05)',
              border: '1px solid rgba(239,68,68,0.15)',
            }}
          >
            <div className="text-5xl mb-4">❌</div>
            <h1 className="text-2xl font-bold text-white mb-3">{t('rejectedTitle')}</h1>
            <p className="text-slate-400 mb-6 leading-relaxed text-sm">{t('rejectedSubtitle')}</p>
            <Link
              href="/onboarding/doctor"
              className="inline-block px-6 py-3 rounded-xl text-white font-medium text-sm transition-all"
              style={{ background: 'linear-gradient(135deg,#10b981,#0891b2)' }}
            >
              {t('reapplyBtn')}
            </Link>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="text-center mb-8">
              <div className="text-5xl mb-3">{hasUploaded ? '⏳' : '📋'}</div>
              <h1 className="text-2xl font-bold text-white mb-2">
                {hasUploaded ? t('underReviewTitle') : t('welcomeTitle')}
              </h1>
              <p className="text-slate-400 text-sm">
                {hasUploaded ? t('underReviewSubtitle') : t('pendingDocsSubtitle')}
              </p>
            </div>

            <div
              className="rounded-2xl p-5 space-y-3"
              style={{
                background: 'rgba(255,255,255,0.03)',
                border: '1px solid rgba(255,255,255,0.08)',
              }}
            >
              <h3 className="text-white font-semibold text-sm mb-3">{t('statusCardTitle')}</h3>
              {progressSteps.map((step) => (
                <div key={step.key} className="flex items-center gap-3">
                  <span className="text-lg w-7 text-center">{step.icon}</span>
                  <p className={`text-sm ${step.done ? 'text-white' : 'text-slate-500'}`}>
                    {step.label}
                  </p>
                  {step.done && (
                    <span
                      className="ms-auto text-xs px-2 py-0.5 rounded-full"
                      style={{ background: 'rgba(16,185,129,0.15)', color: '#34d399' }}
                    >
                      {t('completedBadge')}
                    </span>
                  )}
                </div>
              ))}
            </div>

            {isUnverified && (
              <div
                className="rounded-2xl p-5"
                style={{
                  background: 'rgba(245,158,11,0.08)',
                  border: '1px solid rgba(245,158,11,0.25)',
                }}
              >
                <div className="flex items-start gap-3 mb-4">
                  <span className="text-2xl">⚠️</span>
                  <div>
                    <p className="text-amber-400 font-semibold text-sm">{t('requiredTitle')}</p>
                    <p className="text-slate-400 text-xs mt-1 leading-relaxed">
                      {t('requiredDesc')}
                    </p>
                  </div>
                </div>

                <div className="space-y-2 mb-4">
                  {requiredDocs.map((item) => (
                    <div key={item.key} className="flex items-center gap-2">
                      <span className="text-sm">{item.text}</span>
                    </div>
                  ))}
                </div>

                <Link
                  href="/profile"
                  className="block w-full py-3.5 rounded-xl text-center text-white font-semibold text-sm transition-all"
                  style={{ background: 'linear-gradient(135deg,#f59e0b,#ef4444)' }}
                >
                  {t('uploadDocsNowBtn')}
                </Link>
              </div>
            )}

            {hasUploaded && (
              <div className="space-y-3">
                <div
                  className="flex items-start gap-3 p-4 rounded-xl"
                  style={{
                    background: 'rgba(16,185,129,0.08)',
                    border: '1px solid rgba(16,185,129,0.15)',
                  }}
                >
                  <span className="text-xl">✅</span>
                  <div>
                    <p className="text-emerald-400 text-sm font-medium">{t('docsReceivedTitle')}</p>
                    <p className="text-slate-400 text-xs mt-0.5">{t('docsReceivedDesc')}</p>
                  </div>
                </div>
                <div
                  className="flex items-start gap-3 p-4 rounded-xl"
                  style={{
                    background: 'rgba(59,130,246,0.08)',
                    border: '1px solid rgba(59,130,246,0.15)',
                  }}
                >
                  <span className="text-xl">👨‍💼</span>
                  <div>
                    <p className="text-blue-400 text-sm font-medium">{t('humanReviewTitle')}</p>
                    <p className="text-slate-400 text-xs mt-0.5">{t('humanReviewDesc')}</p>
                  </div>
                </div>
                <div
                  className="flex items-start gap-3 p-4 rounded-xl"
                  style={{
                    background: 'rgba(245,158,11,0.08)',
                    border: '1px solid rgba(245,158,11,0.15)',
                  }}
                >
                  <span className="text-xl">⏱</span>
                  <div>
                    <p className="text-amber-400 text-sm font-medium">{t('expectedTimeTitle')}</p>
                    <p className="text-slate-400 text-xs mt-0.5">{t('expectedTimeDesc')}</p>
                  </div>
                </div>
              </div>
            )}

            <div className="rounded-2xl p-5 bg-emerald-500/10 border border-emerald-500/20 space-y-3 mt-4">
              <div className="flex items-start gap-2.5">
                <span className="text-xl">🩺</span>
                <div>
                  <p className="text-emerald-300 text-sm font-semibold">{t('patientAccessTitle')}</p>
                  <p className="text-slate-400 text-xs mt-1 leading-relaxed">
                    {t('patientAccessDesc')}
                  </p>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <Link
                  href="/doctors"
                  className="py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold text-center transition-all"
                >
                  {t('bookDoctorBtn')}
                </Link>
                <Link
                  href="/dashboard/client/appointments"
                  className="py-2.5 px-3 rounded-xl bg-white/10 hover:bg-white/15 text-slate-100 text-xs font-semibold text-center transition-all"
                >
                  {t('myAppointmentsBtn')}
                </Link>
              </div>
            </div>

            <Link
              href="/"
              className="block text-center text-sm text-slate-500 hover:text-white transition-colors mt-4"
            >
              {t('backHome')}
            </Link>
          </div>
        )}
      </div>
    </div>
  )
}
