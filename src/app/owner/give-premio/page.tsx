'use client'
import { useState, useEffect } from 'react'
import { useSession } from 'next-auth/react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import OwnerSubpageLayout from '@/components/owner/OwnerSubpageLayout'
import { DashboardIcon, type DashboardIconName } from '@/components/dashboard/DashboardIcon'

interface User { id: string; email: string; role: string; premios: any[] }

const premioTypes: ReadonlyArray<{ key: 'MONTHLY' | 'YEARLY' | 'LIFETIME'; labelKey: string; icon: DashboardIconName }> = [
  { key: 'MONTHLY', labelKey: 'typeMonthly', icon: 'calendar' },
  { key: 'YEARLY', labelKey: 'typeYearly', icon: 'star' },
  { key: 'LIFETIME', labelKey: 'typeLifetime', icon: 'infinity' },
]

export default function GivePremioPage() {
  const { data: session, status } = useSession()
  const router = useRouter()
  const t = useTranslations('ownerGivePremio')
  const [searchEmail, setSearchEmail] = useState('')
  const [searchResults, setSearchResults] = useState<User[]>([])
  const [selectedUser, setSelectedUser] = useState<User | null>(null)
  const [selectedType, setSelectedType] = useState('MONTHLY')
  const [notes, setNotes] = useState('')
  const [isSearching, setIsSearching] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null)

  useEffect(() => {
    if (status === 'unauthenticated') router.push('/login')
    if (status === 'authenticated' && session?.user?.role !== 'OWNER') router.push('/unauthorized')
  }, [status, session, router])

  async function handleSearch() {
    if (!searchEmail.trim()) return
    setIsSearching(true)
    setSearchResults([])
    setSelectedUser(null)
    try {
      const res = await fetch(`/api/owner/give-premio?email=${encodeURIComponent(searchEmail)}`)
      const data = await res.json()
      if (data.success) setSearchResults(data.data ?? [])
    } finally { setIsSearching(false) }
  }

  async function handleGive() {
    if (!selectedUser) return
    setIsSaving(true)
    setMessage(null)
    try {
      const res = await fetch('/api/owner/give-premio', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: selectedUser.id, type: selectedType, notes: notes || undefined }),
      })
      const data = await res.json()
      if (data.success && !data.data?.error) {
        setMessage({ type: 'success', text: t('grantSuccess', { email: selectedUser.email }) })
        setSelectedUser(null); setSearchEmail(''); setSearchResults([]); setNotes('')
      } else {
        setMessage({ type: 'error', text: data.error?.message || data.data?.message || t('errorGeneric') })
      }
    } catch { setMessage({ type: 'error', text: t('connectionError') }) }
    finally { setIsSaving(false) }
  }

  const roleLabel = (role: string) => ({ DOCTOR: t('roleDoctor'), FACILITY: t('roleFacility'), CLIENT: t('roleClient') }[role] ?? role)

  return (
    <OwnerSubpageLayout title={t('title')} subtitle={t('subtitle')}>

        {message && (
          <div className={`mb-6 px-4 py-3 rounded-xl text-sm font-medium ${message.type === 'success' ? 'bg-emerald-500/10 border border-emerald-500/20 text-emerald-400' : 'bg-red-500/10 border border-red-500/20 text-red-400'}`}>
            {message.text}
          </div>
        )}

        <div className="bg-white/[0.03] border border-white/[0.08] rounded-2xl p-5 mb-4">
          <h3 className="text-white font-semibold mb-4">{t('searchTitle')}</h3>
          <div className="flex gap-2">
            <input type="email" value={searchEmail}
              onChange={e => setSearchEmail(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && handleSearch()}
              placeholder={t('emailPlaceholder')}
              className="flex-1 bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-white text-sm focus:outline-none focus:border-emerald-500/50" />
            <button onClick={handleSearch} disabled={isSearching}
              className="px-4 py-2.5 bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-white rounded-xl text-sm font-medium transition-all">
              {isSearching ? '...' : t('searchBtn')}
            </button>
          </div>
          {searchResults.length > 0 && (
            <div className="mt-3 space-y-2">
              {searchResults.map(user => (
                <button key={user.id} onClick={() => setSelectedUser(user)}
                  className={`w-full text-start px-4 py-3 rounded-xl border transition-all ${selectedUser?.id === user.id ? 'bg-emerald-500/10 border-emerald-500/30' : 'bg-white/5 border-white/10 hover:border-white/20'}`}>
                  <p className="text-white text-sm font-medium">{user.email}</p>
                  <div className="flex items-center gap-2 mt-1">
                    <span className="text-slate-400 text-xs">{roleLabel(user.role)}</span>
                    {user.premios?.length > 0 && <span className="text-amber-400 text-xs">{t('hasActivePremio')}</span>}
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        {selectedUser && (
          <>
            <div className="bg-white/[0.03] border border-white/[0.08] rounded-2xl p-5 mb-4">
              <h3 className="text-white font-semibold mb-4">{t('typeTitle')}</h3>
              <div className="grid grid-cols-3 gap-3">
                {premioTypes.map(pt => (
                  <button key={pt.key} onClick={() => setSelectedType(pt.key)}
                    className={`py-3 rounded-xl border text-center transition-all ${selectedType === pt.key ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400' : 'bg-white/5 border-white/10 text-slate-400 hover:border-white/20'}`}>
                    <div className="mb-1 flex justify-center"><DashboardIcon name={pt.icon} className="w-6 h-6" /></div>
                    <div className="text-xs font-medium">{t(pt.labelKey)}</div>
                  </button>
                ))}
              </div>
            </div>
            <div className="bg-white/[0.03] border border-white/[0.08] rounded-2xl p-5 mb-4">
              <h3 className="text-white font-semibold mb-3">{t('notesTitle')}</h3>
              <textarea value={notes} onChange={e => setNotes(e.target.value)} placeholder={t('notesPlaceholder')} rows={3}
                className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white text-sm focus:outline-none focus:border-emerald-500/50 resize-none" />
            </div>
            <div className="bg-amber-500/5 border border-amber-500/20 rounded-2xl p-4 mb-4">
              <p className="text-amber-400 text-sm">
                {t.rich('confirmGrant', { type: t(premioTypes.find(pt => pt.key === selectedType)?.labelKey ?? 'typeMonthly'), email: selectedUser.email, strong: (chunks) => <strong>{chunks}</strong> })}
              </p>
            </div>
            <button onClick={handleGive} disabled={isSaving}
              className="w-full py-3 bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-white rounded-xl font-medium transition-all">
              {isSaving ? t('granting') : t('grantBtn')}
            </button>
          </>
        )}
    </OwnerSubpageLayout>
  )
}
