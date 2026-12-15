'use client'
import { useState, useEffect, useCallback } from 'react'
import { useSession } from 'next-auth/react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import OwnerSubpageLayout from '@/components/owner/OwnerSubpageLayout'

export default function OwnerSettingsPage() {
  const { data: session, status } = useSession()
  const router = useRouter()
  const [feePercent, setFeePercent] = useState('5')
  const [minWithdrawal, setMinWithdrawal] = useState('1')
  const [announcement, setAnnouncement] = useState('')
  const [maintenance, setMaintenance] = useState(false)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch('/api/owner/platform-config')
      const json = await res.json()
      if (json.success && json.data) {
        setFeePercent(String(Math.round((json.data.platformFeeRate ?? 0.05) * 10000) / 100))
        setMinWithdrawal(String(json.data.minDoctorWithdrawalPi ?? 1))
        setAnnouncement(json.data.platformAnnouncement ?? '')
        setMaintenance(Boolean(json.data.maintenanceNoticeEnabled))
      }
    } finally { setLoading(false) }
  }, [])

  useEffect(() => {
    if (status === 'unauthenticated') router.push('/login')
    if (status === 'authenticated' && session?.user?.role !== 'OWNER') router.push('/unauthorized')
  }, [status, session, router])

  useEffect(() => {
    if (status === 'authenticated' && session?.user?.role === 'OWNER') void load()
  }, [status, session, load])

  async function handleSave() {
    setSaving(true); setMsg(null)
    try {
      const rate = Math.min(30, Math.max(0, Number(feePercent) || 0)) / 100
      const minW = Math.min(1000, Math.max(0.1, Number(minWithdrawal) || 1))
      const res = await fetch('/api/owner/platform-config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ platformFeeRate: rate, minDoctorWithdrawalPi: minW, platformAnnouncement: announcement, maintenanceNoticeEnabled: maintenance }),
      })
      const json = await res.json()
      setMsg(!res.ok || !json.success ? { type: 'err', text: json?.error?.message ?? 'تعذر حفظ الإعدادات' } : { type: 'ok', text: '✅ تم حفظ إعدادات المنصة وتطبيقها فوراً' })
    } catch { setMsg({ type: 'err', text: 'حدث خطأ في الاتصال' }) } finally { setSaving(false) }
  }

  return (
    <OwnerSubpageLayout title="⚙️ الإعدادات السيادية للمنصة" subtitle="إدارة عمولة المنصة، الحد الأدنى للسحب، والتنبيهات العامة" maxWidth="4xl">
      {loading ? (
        <div className="flex justify-center py-20"><div className="animate-spin w-8 h-8 border-2 border-emerald-500 border-t-transparent rounded-full" /></div>
      ) : (
        <div className="space-y-6">
          <div className="rounded-2xl p-6 mpi-card space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="text-white text-sm font-medium block mb-1">نسبة عمولة المنصة (%)</label>
                <p className="text-slate-400 text-xs mb-2">تُخصم تلقائياً من المواعيد والاستشارات الجديدة (0% - 30%)</p>
                <input type="number" min={0} max={30} step={0.5} value={feePercent} onChange={(e) => setFeePercent(e.target.value)}
                  className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-white text-sm" dir="ltr" />
              </div>
              <div>
                <label className="text-white text-sm font-medium block mb-1">الحد الأدنى لسحب الطبيب (π)</label>
                <p className="text-slate-400 text-xs mb-2">أقل مبلغ يمكن للطبيب طلب سحبه (0.1 - 1000 π)</p>
                <input type="number" min={0.1} max={1000} step={0.5} value={minWithdrawal} onChange={(e) => setMinWithdrawal(e.target.value)}
                  className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-white text-sm" dir="ltr" />
              </div>
            </div>
            <div>
              <label className="text-white text-sm font-medium block mb-1">رسالة تنبيه / إعلان عام للمنصة (اختياري)</label>
              <textarea rows={2} value={announcement} onChange={(e) => setAnnouncement(e.target.value)} placeholder="مثال: تحديث مجدول للنظام..."
                className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-white text-sm resize-none" />
            </div>
            <div className="flex items-center justify-between pt-2 border-t border-white/10">
              <div><p className="text-white text-sm font-medium">تفعيل شريط تنبيه الصيانة</p><p className="text-slate-400 text-xs">علامة تنبيه اختيارية لإبلاغ المستخدمين</p></div>
              <button type="button" onClick={() => setMaintenance((v) => !v)} className={`w-12 h-6 rounded-full transition-all relative ${maintenance ? 'bg-amber-500' : 'bg-white/20'}`}>
                <span className={`absolute top-0.5 w-5 h-5 bg-white rounded-full shadow transition-all ${maintenance ? 'left-6' : 'left-0.5'}`} />
              </button>
            </div>
            {msg && <div className={`px-4 py-3 rounded-xl text-sm border ${msg.type === 'ok' ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-300' : 'bg-red-500/10 border-red-500/25 text-red-300'}`}>{msg.text}</div>}
            <button type="button" onClick={() => void handleSave()} disabled={saving} className="w-full py-3 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-400 hover:to-teal-500 text-white font-semibold text-sm disabled:opacity-50">
              {saving ? 'جاري الحفظ...' : 'حفظ إعدادات المنصة'}
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Link href="/admin/settings" className="rounded-2xl p-4 mpi-card hover:bg-white/[0.06] transition-all"><p className="text-white font-semibold text-sm">🤖 إعدادات التحقق والذكاء الاصطناعي</p><p className="text-slate-400 text-xs mt-1">حدود ثقة AI، تطابق الوجه، والمراجعة البشرية</p></Link>
            <Link href="/owner/risk-config" className="rounded-2xl p-4 mpi-card hover:bg-white/[0.06] transition-all"><p className="text-white font-semibold text-sm">⚡ محرك المخاطر والاحتيال</p><p className="text-slate-400 text-xs mt-1">تخصيص أوزان قواعد التحقق والشبكة</p></Link>
            <Link href="/owner/premio-settings" className="rounded-2xl p-4 mpi-card hover:bg-white/[0.06] transition-all"><p className="text-white font-semibold text-sm">💎 إعدادات باقات البريميو</p><p className="text-slate-400 text-xs mt-1">الأسعار وتفعيل الخطط الشهرية والسنوية</p></Link>
            <Link href="/owner/ads" className="rounded-2xl p-4 mpi-card hover:bg-white/[0.06] transition-all"><p className="text-white font-semibold text-sm">📢 أسعار وإدارة الإعلانات</p><p className="text-slate-400 text-xs mt-1">تسعير المساحات الإعلانية ومراجعة الطلبات</p></Link>
          </div>
        </div>
      )}
    </OwnerSubpageLayout>
  )
}
