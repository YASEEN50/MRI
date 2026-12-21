'use client'
// src/app/admin/settings/page.tsx

import { useState, useEffect, useCallback } from 'react'
import { useSession } from 'next-auth/react'
import { useRouter } from 'next/navigation'
import Navbar from '@/components/common/Navbar'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { useAppLocale } from '@/hooks/useAppLocale'

const CONFIG_FIELDS: Record<string, { type: 'number' | 'bool' }> = {
  ai_confidence_threshold: { type: 'number' },
  face_match_threshold:    { type: 'number' },
  name_match_threshold:    { type: 'number' },
  max_upload_attempts:     { type: 'number' },
  require_human_review:    { type: 'bool'   },
}

export default function AdminSettingsPage() {
  const { data: session, status } = useSession()
  const router    = useRouter()
  const t = useTranslations('adminSettings')
  const { locale, dir } = useAppLocale()
  const [config,  setConfig]  = useState<Record<string, string>>({})
  const [loading, setLoading] = useState(true)
  const [saving,  setSaving]  = useState(false)
  const [message, setMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)

  const fetchConfig = useCallback(async () => {
    try {
      const res  = await fetch('/api/admin/config')
      const data = await res.json()
      setConfig(data.data ?? {})
    } catch {}
    finally { setLoading(false) }
  }, [])

  useEffect(() => {
    if (status === 'unauthenticated') { router.push('/login'); return }
    if (session && session.user.role !== 'OWNER') { router.push('/unauthorized'); return }
    void fetchConfig()
  }, [session, status, router, fetchConfig])

  async function handleSave() {
    setSaving(true)
    setMessage(null)
    try {
      const res  = await fetch('/api/admin/config', {
        method:  'PUT',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify(config),
      })
      const data = await res.json()
      setMessage(
        !res.ok || data.success === false || data.data?.error
          ? { type: 'err', text: data.error?.message ?? data.data?.message ?? t('errorGeneric') }
          : { type: 'ok', text: t('saveSuccess') }
      )
    } catch {
      setMessage({ type: 'err', text: t('errorGeneric') })
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="min-h-screen bg-slate-950" dir={dir}>
      <Navbar locale={locale} />

      <div className="max-w-2xl mx-auto px-4 sm:px-6 py-10">
        <div className="flex items-center gap-4 mb-8">
          <Link href="/admin/verification" className="text-slate-400 hover:text-white text-sm transition-colors">
            {dir === 'rtl' ? '→' : '←'} {t('back')}
          </Link>
          <h1 className="text-xl font-bold text-white">{t('title')}</h1>
        </div>

        {loading ? (
          <div className="flex justify-center py-20">
            <div className="animate-spin w-8 h-8 border-2 border-emerald-500 border-t-transparent rounded-full" />
          </div>
        ) : (
          <div className="bg-white/[0.03] border border-white/[0.08] rounded-2xl p-6 space-y-5">
            {Object.entries(CONFIG_FIELDS).map(([key, meta]) => (
              <div key={key}>
                <div className="flex justify-between items-start mb-2">
                  <div>
                    <label className="text-white font-medium text-sm">{t(`fields.${key}.label`)}</label>
                    <p className="text-slate-500 text-xs mt-0.5">{t(`fields.${key}.desc`)}</p>
                  </div>
                  {meta.type === 'bool' ? (
                    <button
                      onClick={() => setConfig(c => ({ ...c, [key]: c[key] === 'true' ? 'false' : 'true' }))}
                      className={`w-12 h-6 rounded-full transition-all relative ${config[key] === 'true' ? 'bg-emerald-500' : 'bg-white/20'}`}>
                      <div className={`absolute top-0.5 w-5 h-5 bg-white rounded-full shadow transition-all ${config[key] === 'true' ? 'left-6' : 'left-0.5'}`} />
                    </button>
                  ) : (
                    <input
                      type="number" min="0" max="100"
                      value={config[key] ?? ''}
                      onChange={e => setConfig(c => ({ ...c, [key]: e.target.value }))}
                      className="w-20 bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-white text-sm text-center focus:outline-none focus:border-emerald-500/50"
                    />
                  )}
                </div>
                <div className="h-px bg-white/5" />
              </div>
            ))}

            {message && (
              <div className={`px-4 py-3 rounded-xl text-sm ${message.type === 'ok' ? 'bg-emerald-500/10 border border-emerald-500/20 text-emerald-400' : 'bg-red-500/10 border border-red-500/20 text-red-400'}`}>
                {message.text}
              </div>
            )}

            <button onClick={handleSave} disabled={saving}
              className="w-full py-3 bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-400 hover:to-teal-500 disabled:opacity-50 text-white font-semibold rounded-xl transition-all">
              {saving ? t('saving') : t('saveBtn')}
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
