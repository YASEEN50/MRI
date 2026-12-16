'use client'

import { useSession } from 'next-auth/react'
import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import Navbar from '@/components/common/Navbar'
import Link from 'next/link'
import { useAppLocale } from '@/hooks/useAppLocale'

export default function FacilityPendingPage() {
  const { data: session, status } = useSession()
  const router = useRouter()
  const { locale, dir } = useAppLocale()
  const isAr = locale === 'ar'
  const [approvalNotes, setApprovalNotes] = useState<string | null>(null)

  useEffect(() => {
    if (status === 'unauthenticated') {
      router.push('/login')
      return
    }
    if (session?.user?.role && session.user.role !== 'FACILITY') {
      router.push('/')
      return
    }
    if (session?.user?.approvalStatus === 'APPROVED') {
      router.push('/dashboard/facility/overview')
      return
    }
    if (session?.user?.role === 'FACILITY') {
      fetch('/api/facility/profile', { cache: 'no-store' })
        .then((r) => r.json())
        .then((d) => {
          if (d.data?.approvalStatus === 'APPROVED') {
            router.push('/dashboard/facility/overview')
            return
          }
          if (d.data?.approvalNotes) setApprovalNotes(d.data.approvalNotes)
        })
        .catch(() => {})
    }
  }, [session, status, router])

  const isRejected = session?.user?.approvalStatus === 'REJECTED'

  return (
    <div className="min-h-screen bg-slate-950" dir={dir}>
      <Navbar locale={locale} />
      <div className="max-w-lg mx-auto px-4 sm:px-6 py-20 text-center">
        <div className="bg-white/[0.03] border border-white/[0.08] rounded-2xl p-10">
          {isRejected ? (
            <>
              <div className="text-5xl mb-4">❌</div>
              <h1 className="text-2xl font-bold text-white mb-3">
                {isAr ? 'تم رفض طلبك' : 'Application Rejected'}
              </h1>
              <p className="text-slate-400 mb-4 leading-relaxed">
                {isAr
                  ? 'للأسف، تم رفض طلب تسجيل منشأتك. يرجى مراجعة الملاحظات والمستندات المطلوبة ثم إعادة التقديم.'
                  : 'Your facility application was rejected. Please review the notes and required documents, then resubmit.'}
              </p>
              {approvalNotes && (
                <div className="mb-6 p-4 rounded-xl bg-red-500/10 border border-red-500/25 text-red-300 text-sm text-start">
                  <p className="font-semibold mb-1">{isAr ? 'سبب الرفض:' : 'Rejection reason:'}</p>
                  <p>{approvalNotes}</p>
                </div>
              )}
              <div className="flex flex-wrap justify-center gap-3">
                <Link
                  href="/onboarding/facility"
                  className="px-6 py-3 bg-emerald-500 hover:bg-emerald-400 text-white rounded-xl text-sm font-medium transition-all"
                >
                  {isAr ? 'تعديل البيانات وإعادة التقديم' : 'Update & Resubmit'}
                </Link>
                <Link
                  href="/facility/verify"
                  className="px-6 py-3 bg-white/10 hover:bg-white/15 border border-white/10 text-white rounded-xl text-sm font-medium transition-all"
                >
                  {isAr ? 'رفع المستندات' : 'Upload Documents'}
                </Link>
              </div>
            </>
          ) : (
            <>
              <div className="text-5xl mb-4">⏳</div>
              <h1 className="text-2xl font-bold text-white mb-3">
                {isAr ? 'منشأتك قيد المراجعة' : 'Facility Under Review'}
              </h1>
              <p className="text-slate-400 mb-6 leading-relaxed">
                {isAr
                  ? 'شكراً لتسجيل منشأتك! يقوم فريقنا حالياً بمراجعة المستندات والترخيص. سيتم إعلامك فور اتخاذ القرار.'
                  : 'Thank you for registering your facility! Our team is reviewing your license and documents.'}
              </p>
              <div className="flex flex-col gap-3">
                <div className="flex items-center gap-3 bg-amber-500/10 border border-amber-500/20 rounded-xl px-4 py-3 text-start">
                  <span className="text-2xl">📋</span>
                  <div>
                    <p className="text-amber-400 font-medium text-sm">
                      {isAr ? 'ماذا يحدث الآن؟' : 'What happens now?'}
                    </p>
                    <p className="text-slate-400 text-xs mt-0.5">
                      {isAr ? 'يراجع فريقنا ترخيص منشأتك ومستنداتها' : 'Our verification team reviews your facility license'}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-3 bg-blue-500/10 border border-blue-500/20 rounded-xl px-4 py-3 text-start">
                  <span className="text-2xl">⏱</span>
                  <div>
                    <p className="text-blue-400 font-medium text-sm">
                      {isAr ? 'المدة المتوقعة' : 'Expected time'}
                    </p>
                    <p className="text-slate-400 text-xs mt-0.5">
                      {isAr ? 'عادةً خلال 1-3 أيام عمل' : 'Usually 1–3 business days'}
                    </p>
                  </div>
                </div>
              </div>
              <Link
                href="/facility/verify"
                className="inline-block mt-4 px-6 py-2.5 rounded-xl text-sm text-violet-400 border border-violet-500/30 bg-violet-500/10 hover:bg-violet-500/20 transition-all"
              >
                📄 {isAr ? 'رفع / تحديث المستندات' : 'Upload / Update Documents'}
              </Link>
              <Link href="/" className="inline-block mt-4 ms-3 text-sm text-slate-400 hover:text-white transition-colors">
                {isAr ? 'العودة للصفحة الرئيسية' : 'Back to Home'}
              </Link>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
