'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useSession } from 'next-auth/react'
import { Role } from '@prisma/client'
import DashboardShell from '@/components/dashboard/DashboardShell'
import { useRequireAuth } from '@/hooks/useRequireAuth'
import { useAppLocale } from '@/hooks/useAppLocale'

interface HubAnalytics {
  overview?: {
    totalAppointments?: number
    completedTotal?: number
    pendingCount?: number
  }
  reviews?: {
    total?: number
    average?: number
  }
  earnings?: {
    piBalance?: number
  }
}

interface HubSettings {
  firstName?: string
  lastName?: string
  specialization?: string
  city?: string | null
  country?: string
  consultationFee?: number | null
  approvalStatus?: string
}

interface HubAppointment {
  id: string
  status: string
  type: string
  scheduledAt: string
  clientName?: string
  reason?: string
  canJoinVideo?: boolean
  videoJoinPath?: string | null
}

const HUB_SECTIONS = [
  { href: '/dashboard/doctor/schedule', icon: '📅', titleAr: 'جدول المواعيد والوصفات', titleEn: 'Schedule & Rx', descAr: 'تأكيد المواعيد، فتح ملف المريض وإصدار الوصفات', descEn: 'Manage visits, patient records & Rx', color: '#10b981' },
  { href: '/dashboard/doctor/instant-consult', icon: '⚡', titleAr: 'الاستشارات الفورية', titleEn: 'Instant Consult', descAr: 'استقبال طلبات الفيديو الفورية بالـ Pi', descEn: 'Accept urgent live video consultations', color: '#f59e0b' },
  { href: '/dashboard/doctor/chat', icon: '💬', titleAr: 'محادثات المرضى', titleEn: 'Patient Chat', descAr: 'متابعة الرسائل وإصدار التقارير من الدردشة', descEn: 'Follow up with patients & issue Rx', color: '#38bdf8' },
  { href: '/dashboard/doctor/settings', icon: '🏥', titleAr: 'إعدادات العيادة والموقع', titleEn: 'Clinic & Map Settings', descAr: 'تحديد المدينة على الخريطة وعنوان الوصفة والرسوم', descEn: 'Set map city, clinic address & fee', color: '#2dd4bf' },
  { href: '/dashboard/doctor/availability', icon: '🕒', titleAr: 'ساعات التوفر', titleEn: 'Availability', descAr: 'ضبط أيام وأوقات العمل الأسبوعية', descEn: 'Configure weekly consultation hours', color: '#60a5fa' },
  { href: '/dashboard/doctor/payment-settings', icon: '💳', titleAr: 'سياسة الدفع بالـ Pi', titleEn: 'Payment Policy', descAr: 'الدفع المسبق أو الإيداع أو عند الزيارة', descEn: 'Configure Pi payment & deposit policy', color: '#a78bfa' },
  { href: '/dashboard/doctor/analytics', icon: '📊', titleAr: 'التحليلات والأداء', titleEn: 'Analytics', descAr: 'إحصائيات المواعيد والتقييمات والأرباح', descEn: 'Performance metrics & revenue breakdown', color: '#818cf8' },
  { href: '/dashboard/doctor/withdrawals', icon: '💸', titleAr: 'سحب مستحقات Pi', titleEn: 'Pi Withdrawals', descAr: 'طلب تحويل الأرباح إلى محفظة Pi', descEn: 'Withdraw earned Pi to wallet', color: '#34d399' },
  { href: '/dashboard/doctor/transactions', icon: '🧾', titleAr: 'السجل المالي', titleEn: 'Transactions', descAr: 'متابعة جميع الدفعات والعمولات', descEn: 'View all completed payments & fees', color: '#fbbf24' },
  { href: '/dashboard/doctor/publications', icon: '📝', titleAr: 'المنشورات الطبية', titleEn: 'Publications', descAr: 'نشر مقالات وتوعية طبية للمرضى', descEn: 'Publish verified medical articles', color: '#fb923c' },
  { href: '/dashboard/doctor/referrals', icon: '🤝', titleAr: 'التحويلات الطبية', titleEn: 'Referrals', descAr: 'إحالة المرضى بين الأطباء المتخصصين', descEn: 'Refer patients across specialists', color: '#f472b6' },
  { href: '/dashboard/doctor/premio', icon: '💎', titleAr: 'اشتراك بريميو', titleEn: 'Premio Plan', descAr: 'تفعيل ظهور ملفك في البحث والخريطة', descEn: 'Boost profile visibility on map & search', color: '#c084fc' },
  { href: '/dashboard/client/appointments', icon: '🩺', titleAr: 'رعايتي الشخصية (كمريض)', titleEn: 'My Personal Care', descAr: 'حجز مواعيدك لدى زملائك الأطباء وسجلك الطبي', descEn: 'Book visits with colleague doctors & view personal Rx', color: '#22d3ee' },
]

export default function UnifiedDoctorDashboard() {
  const { isLoading, isAuthenticated } = useRequireAuth({ roles: [Role.DOCTOR] })
  const { data: session, update } = useSession()
  const { locale, dateLocale } = useAppLocale()
  const isAr = locale === 'ar'
  const router = useRouter()

  const [analytics, setAnalytics] = useState<HubAnalytics | null>(null)
  const [settings, setSettings] = useState<HubSettings | null>(null)
  const [appointments, setAppointments] = useState<HubAppointment[]>([])
  const [sampleLoading, setSampleLoading] = useState(false)
  const [exitingPreview, setExitingPreview] = useState(false)
  const [sampleResult, setSampleResult] = useState<{ appointmentId: string; videoUrl: string } | null>(null)
  const [previewErr, setPreviewErr] = useState<string | null>(null)

  const isOwnerPreview = Boolean(session?.user?.isOwnerPreview)

  useEffect(() => {
    if (isLoading || !isAuthenticated) return
    let active = true
    Promise.all([
      fetch('/api/analytics/doctor').then(r => r.json()).catch(() => null),
      fetch('/api/doctor/settings').then(r => r.json()).catch(() => null),
      fetch('/api/appointments?limit=6').then(r => r.json()).catch(() => null),
    ]).then(([aJson, sJson, apJson]) => {
      if (!active) return
      if (aJson?.success) setAnalytics(aJson.data)
      if (sJson?.success) setSettings(sJson.data)
      if (apJson?.success && Array.isArray(apJson.data)) setAppointments(apJson.data)
    })
    return () => {
      active = false
    }
  }, [isLoading, isAuthenticated])

  async function handleCreatePreviewSample() {
    setSampleLoading(true)
    setPreviewErr(null)
    try {
      const res = await fetch('/api/owner/preview-sample', { method: 'POST' })
      const json = await res.json()
      if (!res.ok || !json.success) {
        setPreviewErr(json.error?.message || 'تعذر إنشاء موعد المعاينة')
        return
      }
      setSampleResult({
        appointmentId: json.data.appointmentId,
        videoUrl: json.data.videoUrl,
      })
      const apRes = await fetch('/api/appointments?limit=6')
      const apJson = await apRes.json().catch(() => null)
      if (apJson?.success && Array.isArray(apJson.data)) setAppointments(apJson.data)
    } catch {
      setPreviewErr('حدث خطأ في الاتصال')
    } finally {
      setSampleLoading(false)
    }
  }

  async function handleExitPreview() {
    setExitingPreview(true)
    setPreviewErr(null)
    try {
      const res = await fetch('/api/owner/preview-role', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: 'OWNER' }),
      })
      if (!res.ok) {
        setPreviewErr('تعذر العودة إلى لوحة المالك')
        setExitingPreview(false)
        return
      }
      await update({ previewRole: 'OWNER' })
      router.push('/owner')
    } catch {
      setPreviewErr('حدث خطأ في الاتصال')
      setExitingPreview(false)
    }
  }

  if (isLoading) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center">
        <div className="animate-spin w-8 h-8 border-2 border-emerald-500 border-t-transparent rounded-full" />
      </div>
    )
  }

  const upcomingCount = analytics?.overview?.pendingCount ?? appointments.filter(a => ['PENDING', 'CONFIRMED'].includes(a.status)).length
  const completedCount = analytics?.overview?.completedTotal ?? 0
  const avgRating = analytics?.reviews?.average ?? 0
  const piBalance = analytics?.earnings?.piBalance ?? 0

  return (
    <DashboardShell>
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8">
        {isOwnerPreview && (
          <div className="mb-6 rounded-2xl p-4 sm:p-5 bg-gradient-to-r from-purple-500/15 via-indigo-500/10 to-emerald-500/10 border border-purple-400/30">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div>
                <p className="text-purple-200 font-semibold text-sm">
                  👑 {isAr ? 'أنت تتصفح المنصة الآن بوضع معاينة الطبيب (خاص بالمالك)' : 'Owner Doctor-Preview Mode Active'}
                </p>
                <p className="text-slate-300 text-xs mt-1">
                  {isAr
                    ? 'يمكنك تجربة جدول الطبيب، غرفة الفيديو، فحص ملف المريض، وإصدار الوصفة الطبية والعودة للوحة المالك في أي لحظة.'
                    : 'Test schedule, video calls, patient medical records and prescriptions safely, then return to Owner Panel anytime.'}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={handleCreatePreviewSample}
                  disabled={sampleLoading}
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold disabled:opacity-50 transition-all"
                >
                  {sampleLoading
                    ? (isAr ? 'جاري التجهيز...' : 'Preparing...')
                    : (isAr ? '🧪 إنشاء موعد وملف مريض تجريبي' : '🧪 Create Sample Visit')}
                </button>
                <button
                  type="button"
                  onClick={handleExitPreview}
                  disabled={exitingPreview}
                  className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 border border-white/20 text-white text-xs font-semibold disabled:opacity-50 transition-all"
                >
                  {exitingPreview
                    ? (isAr ? 'جاري العودة...' : 'Returning...')
                    : (isAr ? '↩ العودة إلى لوحة المالك' : '↩ Exit to Owner Panel')}
                </button>
              </div>
            </div>
            {previewErr && (
              <p className="mt-3 text-xs text-red-300">{previewErr}</p>
            )}
            {sampleResult && (
              <div className="mt-3 pt-3 border-t border-white/10 flex flex-wrap items-center gap-3 text-xs">
                <span className="text-emerald-300">
                  ✅ {isAr ? 'تم تجهيز موعد فيديو تجريبي + تحليل مخبري للمريض!' : 'Sample confirmed video visit + lab record ready!'}
                </span>
                <Link
                  href={sampleResult.videoUrl}
                  className="px-3 py-1.5 rounded-lg bg-purple-600 hover:bg-purple-500 text-white font-semibold"
                >
                  🎥 {isAr ? 'فتح غرفة الفيديو والفحص الآن' : 'Open Video Exam Room'}
                </Link>
                <Link
                  href="/dashboard/doctor/schedule"
                  className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-slate-200 font-medium"
                >
                  📅 {isAr ? 'عرض في جدول المواعيد' : 'Open in Schedule'}
                </Link>
              </div>
            )}
          </div>
        )}

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-8">
          <div>
            <h1 className="text-2xl font-bold text-white">
              {settings?.firstName
                ? `${isAr ? 'مركز إدارة الطبيب — ' : 'Doctor Command Hub — '}${settings.firstName} ${settings.lastName ?? ''}`
                : (isAr ? 'مركز إدارة الطبيب 🩺' : 'Doctor Command Hub 🩺')}
            </h1>
            <p className="text-slate-400 text-sm mt-1">
              {[settings?.specialization, settings?.city].filter(Boolean).join(' · ') ||
                (isAr ? 'الوصول السريع للمواعيد، الفيديو، الوصفات، وإعدادات العيادة' : 'Quick access to appointments, video rooms, Rx & clinic settings')}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link
              href="/dashboard/doctor/schedule"
              className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold transition-all"
            >
              📅 {isAr ? 'جدول المواعيد' : 'Schedule'}
            </Link>
            <Link
              href="/dashboard/doctor/settings"
              className="px-4 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-slate-200 text-sm font-medium transition-all"
            >
              ⚙️ {isAr ? 'إعدادات العيادة' : 'Clinic Settings'}
            </Link>
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
          <div className="rounded-2xl p-4 bg-white/[0.03] border border-white/[0.08]">
            <p className="text-xs text-slate-400">{isAr ? 'مواعيد قادمة' : 'Upcoming Visits'}</p>
            <p className="text-2xl font-bold text-amber-400 mt-1">{upcomingCount}</p>
          </div>
          <div className="rounded-2xl p-4 bg-white/[0.03] border border-white/[0.08]">
            <p className="text-xs text-slate-400">{isAr ? 'استشارات مكتملة' : 'Completed'}</p>
            <p className="text-2xl font-bold text-emerald-400 mt-1">{completedCount}</p>
          </div>
          <div className="rounded-2xl p-4 bg-white/[0.03] border border-white/[0.08]">
            <p className="text-xs text-slate-400">{isAr ? 'متوسط التقييم' : 'Rating'}</p>
            <p className="text-2xl font-bold text-sky-400 mt-1">{avgRating > 0 ? `⭐ ${avgRating}` : '—'}</p>
          </div>
          <div className="rounded-2xl p-4 bg-purple-500/10 border border-purple-500/25">
            <p className="text-xs text-purple-200">{isAr ? 'رصيدك المتاح (π)' : 'Pi Balance'}</p>
            <p className="text-2xl font-bold text-purple-300 mt-1" dir="ltr">{piBalance.toFixed(4)} π</p>
          </div>
        </div>

        <h2 className="text-white font-semibold text-base mb-4">
          {isAr ? 'أقسام وأدوات الطبيب' : 'Doctor Tools & Workspace'}
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 mb-8">
          {HUB_SECTIONS.map(sec => (
            <Link
              key={sec.href}
              href={sec.href}
              className="rounded-2xl p-4 bg-white/[0.03] hover:bg-white/[0.06] border border-white/[0.08] hover:border-white/20 transition-all flex items-start gap-3 group"
            >
              <div
                className="w-10 h-10 rounded-xl flex items-center justify-center text-lg shrink-0"
                style={{ background: `${sec.color}18`, border: `1px solid ${sec.color}33` }}
              >
                {sec.icon}
              </div>
              <div className="min-w-0">
                <p className="text-white text-sm font-semibold group-hover:text-emerald-300 transition-colors">
                  {isAr ? sec.titleAr : sec.titleEn}
                </p>
                <p className="text-slate-400 text-xs mt-1 leading-relaxed">
                  {isAr ? sec.descAr : sec.descEn}
                </p>
              </div>
            </Link>
          ))}
        </div>

        <div className="rounded-2xl p-5 bg-white/[0.03] border border-white/[0.08]">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-white font-semibold text-base">
              {isAr ? 'أحدث المواعيد' : 'Recent Appointments'}
            </h2>
            <Link href="/dashboard/doctor/schedule" className="text-xs text-emerald-400 hover:underline">
              {isAr ? 'عرض الجدول الكامل ←' : 'Full Schedule →'}
            </Link>
          </div>
          {appointments.length === 0 ? (
            <p className="text-slate-400 text-sm py-4">
              {isAr ? 'لا توجد مواعيد حالياً.' : 'No appointments yet.'}
            </p>
          ) : (
            <div className="space-y-2.5">
              {appointments.map(a => (
                <div
                  key={a.id}
                  className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl bg-white/[0.02] border border-white/[0.06]"
                >
                  <div>
                    <p className="text-white text-sm font-medium">
                      {a.clientName || (isAr ? 'مريض' : 'Patient')} ·{' '}
                      <span className="text-xs text-slate-400">
                        {new Date(a.scheduledAt).toLocaleString(dateLocale, { dateStyle: 'medium', timeStyle: 'short' })}
                      </span>
                    </p>
                    {a.reason && <p className="text-slate-400 text-xs mt-0.5">{a.reason}</p>}
                  </div>
                  <div className="flex items-center gap-2">
                    {a.canJoinVideo && a.videoJoinPath && (
                      <Link
                        href={a.videoJoinPath}
                        className="px-3 py-1.5 rounded-lg bg-purple-600 hover:bg-purple-500 text-white text-xs font-medium"
                      >
                        🎥 {isAr ? 'دخول الفيديو' : 'Join Video'}
                      </Link>
                    )}
                    <Link
                      href="/dashboard/doctor/schedule"
                      className="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-slate-200 text-xs font-medium"
                    >
                      {isAr ? 'إدارة / وصفة' : 'Manage / Rx'}
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </DashboardShell>
  )
}
