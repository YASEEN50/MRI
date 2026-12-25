'use client'

import { useState, useEffect, useCallback } from 'react'
import { useSession } from 'next-auth/react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useAppLocale } from '@/hooks/useAppLocale'
import Link from 'next/link'
import DashboardShell from '@/components/dashboard/DashboardShell'
import { DashboardIcon } from '@/components/dashboard/DashboardIcon'

interface FacilityDoctor {
  doctorId: string
  role?: string | null
  isActive: boolean
  doctor: {
    firstName: string
    lastName: string
    specialization: string
    averageRating: number
    totalReviews?: number
    city?: string
    yearsOfExperience?: number
  }
}

interface SearchDoctor {
  id: string
  fullName: string
  specialization: string
  city: string
  averageRating: number
  yearsOfExperience: number
  isAlreadyLinked: boolean
}

export default function FacilityDoctorsPage() {
  const { data: session, status } = useSession()
  const router = useRouter()
  const tf = useTranslations('dashboard.facility')
  const { dir } = useAppLocale()
  const backArrow = dir === 'rtl' ? '→' : '←'
  const forwardArrow = dir === 'rtl' ? '←' : '→'
  const tx = useTranslations('dashboardExtra')

  const [doctors, setDoctors] = useState<FacilityDoctor[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [showAdd, setShowAdd] = useState(false)
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<SearchDoctor[]>([])
  const [searching, setSearching] = useState(false)
  const [selectedDoctorId, setSelectedDoctorId] = useState('')
  const [linkRole, setLinkRole] = useState('')
  const [saving, setSaving] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editRole, setEditRole] = useState('')
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null)

  const loadDoctors = useCallback(async () => {
    try {
      const r = await fetch('/api/facility/doctors')
      const d = await r.json()
      setDoctors(d.data ?? [])
    } catch {
      /* ignore */
    } finally {
      setIsLoading(false)
    }
  }, [])

  const runSearch = useCallback(async (q: string) => {
    setSearching(true)
    try {
      const res = await fetch(`/api/facility/doctors/search?q=${encodeURIComponent(q)}`)
      const data = await res.json()
      setResults(data.data ?? [])
    } catch {
      setResults([])
    } finally {
      setSearching(false)
    }
  }, [])

  useEffect(() => {
    if (status === 'unauthenticated') {
      router.push('/login')
      return
    }
    if (session && session.user.role !== 'FACILITY') {
      router.push('/unauthorized')
      return
    }
    if (session) void loadDoctors()
  }, [session, status, router, loadDoctors])

  useEffect(() => {
    if (!showAdd) return
    const timer = setTimeout(() => void runSearch(query), 250)
    return () => clearTimeout(timer)
  }, [showAdd, query, runSearch])

  async function handleLinkDoctor(doctorId: string) {
    setSaving(true)
    setFeedback(null)
    try {
      const res = await fetch('/api/facility/doctors', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ doctorId, role: linkRole.trim() || undefined }),
      })
      const data = await res.json()
      if (!res.ok || data.data?.error) {
        setFeedback({ type: 'error', text: data.error?.message ?? data.data?.message ?? tf('doctors_link_error') })
        return
      }
      setFeedback({ type: 'success', text: tf('doctors_linked_ok') })
      setLinkRole('')
      setSelectedDoctorId('')
      await Promise.all([loadDoctors(), runSearch(query)])
    } catch {
      setFeedback({ type: 'error', text: tf('doctors_link_error') })
    } finally {
      setSaving(false)
    }
  }

  async function handleToggleActive(doc: FacilityDoctor) {
    const res = await fetch(`/api/facility/doctors/${doc.doctorId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ isActive: !doc.isActive }),
    })
    if (res.ok) await loadDoctors()
  }

  async function handleSaveRole(doctorId: string) {
    setSaving(true)
    try {
      const res = await fetch(`/api/facility/doctors/${doctorId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: editRole.trim() || null }),
      })
      if (res.ok) {
        setEditingId(null)
        await loadDoctors()
      }
    } finally {
      setSaving(false)
    }
  }

  async function handleUnlink(doctorId: string) {
    const res = await fetch(`/api/facility/doctors/${doctorId}`, { method: 'DELETE' })
    if (res.ok) {
      setConfirmRemoveId(null)
      setFeedback({ type: 'success', text: tf('doctors_unlinked_ok') })
      await loadDoctors()
      if (showAdd) void runSearch(query)
    }
  }

  if (isLoading) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center">
        <div className="animate-spin w-8 h-8 border-2 border-teal-500 border-t-transparent rounded-full" />
      </div>
    )
  }

  return (
    <DashboardShell>
      <div className="max-w-4xl mx-auto px-4 sm:px-6 py-10">
        <div className="flex flex-wrap items-center justify-between gap-4 mb-8">
          <div>
            <Link href="/dashboard/facility/overview" className="text-slate-400 hover:text-white text-sm">
              {backArrow} {tf('overview_title')}
            </Link>
            <h1 className="text-2xl font-bold text-white mt-2">{tf('doctors_title')}</h1>
            <p className="text-slate-400 text-sm mt-1">{tf('doctors_count', { count: doctors.length })}</p>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setShowAdd((v) => !v)}
              className="px-4 py-2 bg-teal-500 hover:bg-teal-400 text-white rounded-xl text-sm font-medium transition-all"
            >
              {showAdd ? tf('close_panel') : tf('add_doctor')}
            </button>
            <Link
              href="/doctors"
              className="px-4 py-2 bg-white/5 hover:bg-white/10 border border-white/10 text-slate-300 rounded-xl text-sm transition-all"
            >
              {tf('browse_doctors')}
            </Link>
          </div>
        </div>

        {feedback && (
          <div
            className={`mb-5 px-4 py-3 rounded-xl text-sm border ${
              feedback.type === 'success'
                ? 'bg-emerald-500/10 border-emerald-500/20 text-emerald-300'
                : 'bg-red-500/10 border-red-500/20 text-red-300'
            }`}
          >
            {feedback.text}
          </div>
        )}

        {showAdd && (
          <div className="mb-8 bg-white/[0.03] border border-teal-500/30 rounded-2xl p-5 space-y-4">
            <h2 className="text-white font-semibold text-sm">{tf('doctors_search_title')}</h2>
            <div className="grid sm:grid-cols-2 gap-3">
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={tf('doctors_search_placeholder')}
                className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-white text-sm placeholder-slate-500 focus:outline-none focus:border-teal-500/50"
              />
              <input
                value={linkRole}
                onChange={(e) => setLinkRole(e.target.value)}
                placeholder={tf('dept_doctors_role_placeholder')}
                className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-white text-sm placeholder-slate-500 focus:outline-none focus:border-teal-500/50"
              />
            </div>

            {searching ? (
              <p className="text-slate-400 text-xs">{tf('searching')}</p>
            ) : results.length === 0 ? (
              <p className="text-slate-500 text-xs">{tf('doctors_search_empty')}</p>
            ) : (
              <div className="space-y-2 max-h-72 overflow-y-auto">
                {results.map((r) => (
                  <div
                    key={r.id}
                    className="flex items-center justify-between gap-3 p-3 rounded-xl bg-white/[0.03] border border-white/[0.07]"
                  >
                    <div className="min-w-0">
                      <p className="text-white text-sm font-medium truncate">{tx('doctorPrefix')} {r.fullName}</p>
                      <p className="text-emerald-400 text-xs truncate">
                        <span className="inline-flex items-center gap-1">{r.specialization} · {r.city} · <DashboardIcon name="star" className="w-3 h-3 text-amber-400" /> {r.averageRating.toFixed(1)}</span>
                      </p>
                    </div>
                    {r.isAlreadyLinked ? (
                      <span className="px-3 py-1 rounded-lg bg-white/5 text-slate-400 text-xs flex-shrink-0">
                        {tf('doctors_already_linked')}
                      </span>
                    ) : (
                      <button
                        type="button"
                        disabled={saving && selectedDoctorId === r.id}
                        onClick={() => {
                          setSelectedDoctorId(r.id)
                          void handleLinkDoctor(r.id)
                        }}
                        className="px-3 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-500 text-white text-xs font-medium disabled:opacity-50 flex-shrink-0"
                      >
                        {tf('doctors_link_btn')}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {doctors.length === 0 ? (
          <div className="text-center py-20 bg-white/[0.03] border border-white/[0.08] rounded-2xl">
            <div className="mb-4 flex justify-center text-slate-400"><DashboardIcon name="doctor" className="w-12 h-12" /></div>
            <p className="text-slate-400 mb-4">{tf('no_doctors')}</p>
            <button
              type="button"
              onClick={() => setShowAdd(true)}
              className="px-6 py-3 bg-teal-500 hover:bg-teal-400 text-white rounded-xl text-sm font-medium transition-all"
            >
              {tf('add_doctor')}
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            {doctors.map((d) => (
              <div
                key={d.doctorId}
                className={`bg-white/[0.03] border rounded-2xl p-5 transition-all ${
                  d.isActive ? 'border-white/[0.08]' : 'border-white/[0.05] opacity-70'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-center gap-4 min-w-0">
                    <div className="w-12 h-12 rounded-xl bg-emerald-500/10 flex items-center justify-center text-emerald-400 font-bold text-lg flex-shrink-0">
                      {d.doctor.firstName[0]}
                    </div>
                    <div className="min-w-0">
                      <Link
                        href={`/doctors/${d.doctorId}`}
                        className="font-semibold text-white hover:text-teal-300 transition-colors"
                      >
                        {tx('doctorPrefix')} {d.doctor.firstName} {d.doctor.lastName}
                      </Link>
                      <p className="text-emerald-400 text-sm">
                        <span className="inline-flex items-center gap-1">{d.doctor.specialization} · <DashboardIcon name="star" className="w-3.5 h-3.5 text-amber-400" /> {d.doctor.averageRating.toFixed(1)}</span>
                      </p>
                      {d.role && <p className="text-slate-400 text-xs mt-0.5">{d.role}</p>}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleToggleActive(d)}
                      className={`px-3 py-1.5 text-xs rounded-lg border ${
                        d.isActive
                          ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
                          : 'bg-slate-500/10 text-slate-400 border-slate-500/20'
                      }`}
                    >
                      {d.isActive ? tf('active') : tf('inactive')}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingId(editingId === d.doctorId ? null : d.doctorId)
                        setEditRole(d.role ?? '')
                      }}
                      className="px-3 py-1.5 text-xs rounded-lg border border-white/10 text-slate-300 hover:bg-white/5"
                    >
                      {tf('edit_role')}
                    </button>
                    {confirmRemoveId === d.doctorId ? (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void handleUnlink(d.doctorId)}
                          className="px-3 py-1.5 text-xs rounded-lg bg-red-600 hover:bg-red-500 text-white"
                        >
                          {tf('confirm_remove')}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmRemoveId(null)}
                          className="px-2 py-1.5 text-xs text-slate-400"
                        >
                          ✕
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmRemoveId(d.doctorId)}
                        className="px-3 py-1.5 text-xs rounded-lg border border-red-500/20 text-red-400 hover:bg-red-500/10"
                      >
                        {tf('doctors_unlink_btn')}
                      </button>
                    )}
                  </div>
                </div>

                {editingId === d.doctorId && (
                  <div className="mt-4 pt-3 border-t border-white/10 flex flex-wrap gap-2">
                    <input
                      value={editRole}
                      onChange={(e) => setEditRole(e.target.value)}
                      placeholder={tf('dept_doctors_role_placeholder')}
                      className="flex-1 min-w-[200px] bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-white text-xs"
                    />
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void handleSaveRole(d.doctorId)}
                      className="px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-medium disabled:opacity-50"
                    >
                      {tf('save_btn')}
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </DashboardShell>
  )
}
