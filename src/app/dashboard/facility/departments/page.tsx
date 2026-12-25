'use client'

import { useState, useEffect, useCallback } from 'react'
import { useSession } from 'next-auth/react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { useAppLocale } from '@/hooks/useAppLocale'
import DashboardShell from '@/components/dashboard/DashboardShell'
import { DashboardIcon } from '@/components/dashboard/DashboardIcon'

interface Department {
  id: string
  code: string | null
  name: string
  nameEn: string | null
  icon: string | null
  floor: string | null
  phone: string | null
  isActive: boolean
  shiftsCount: number
  doctorsCount: number
}

const DEPT_ICONS = ['🏥', '🚨', '🩺', '🔪', '👶', '❤️', '🦴', '📡', '🔬', '👁️', '🦷', '🧠']

export default function FacilityDepartmentsPage() {
  const { data: session, status } = useSession()
  const router = useRouter()
  const tf = useTranslations('dashboard.facility')
  const { dir } = useAppLocale()
  const backArrow = dir === 'rtl' ? '→' : '←'
  const forwardArrow = dir === 'rtl' ? '←' : '→'

  const [departments, setDepartments] = useState<Department[]>([])
  const [loading, setLoading] = useState(true)
  const [seeding, setSeeding] = useState(false)
  const [saving, setSaving] = useState(false)
  const [showCreate, setShowCreate] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  const [form, setForm] = useState({
    name: '',
    nameEn: '',
    icon: '🏥',
    floor: '',
    phone: '',
  })

  const [editForm, setEditForm] = useState({
    name: '',
    nameEn: '',
    icon: '🏥',
    floor: '',
    phone: '',
  })

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch('/api/facility/departments')
      const data = await res.json()
      setDepartments(data.data ?? [])
    } catch {
      setError(tf('departments_load_error'))
    } finally {
      setLoading(false)
    }
  }, [tf])

  useEffect(() => {
    if (status === 'unauthenticated') {
      router.push('/login')
      return
    }
    if (session && session.user.role !== 'FACILITY') {
      router.push('/unauthorized')
      return
    }
    void load()
  }, [session, status, router, load])

  async function seedDefaults() {
    setSeeding(true)
    setMessage('')
    setError('')
    try {
      const res = await fetch('/api/facility/departments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'seed_defaults' }),
      })
      const data = await res.json()
      if (!data.success) {
        setError(data.error?.message ?? tf('departments_seed_error'))
        return
      }
      setMessage(tf('departments_seeded', { count: data.data?.seeded ?? 0 }))
      await load()
    } catch {
      setError(tf('departments_seed_error'))
    } finally {
      setSeeding(false)
    }
  }

  async function createDepartment(e: React.FormEvent) {
    e.preventDefault()
    if (!form.name.trim()) return
    setSaving(true)
    setMessage('')
    setError('')
    try {
      const res = await fetch('/api/facility/departments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: form.name.trim(),
          nameEn: form.nameEn.trim() || undefined,
          icon: form.icon || '🏥',
          floor: form.floor.trim() || undefined,
          phone: form.phone.trim() || undefined,
        }),
      })
      const data = await res.json()
      if (!res.ok || !data.success) {
        setError(data.error?.message ?? tf('departments_save_error'))
        return
      }
      setForm({ name: '', nameEn: '', icon: '🏥', floor: '', phone: '' })
      setShowCreate(false)
      setMessage(tf('departments_added_ok'))
      await load()
    } catch {
      setError(tf('departments_save_error'))
    } finally {
      setSaving(false)
    }
  }

  function startEdit(d: Department) {
    setEditingId(d.id)
    setEditForm({
      name: d.name,
      nameEn: d.nameEn ?? '',
      icon: d.icon ?? '🏥',
      floor: d.floor ?? '',
      phone: d.phone ?? '',
    })
  }

  async function saveEdit(id: string) {
    setSaving(true)
    setError('')
    try {
      const res = await fetch(`/api/facility/departments/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: editForm.name.trim(),
          nameEn: editForm.nameEn.trim() || undefined,
          icon: editForm.icon || '🏥',
          floor: editForm.floor.trim() || undefined,
          phone: editForm.phone.trim() || undefined,
        }),
      })
      if (!res.ok) {
        setError(tf('departments_save_error'))
        return
      }
      setEditingId(null)
      await load()
    } finally {
      setSaving(false)
    }
  }

  async function toggleActive(id: string, isActive: boolean) {
    await fetch(`/api/facility/departments/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ isActive: !isActive }),
    })
    await load()
  }

  async function deleteDepartment(id: string) {
    const res = await fetch(`/api/facility/departments/${id}`, { method: 'DELETE' })
    if (res.ok) {
      setConfirmDeleteId(null)
      await load()
    }
  }

  return (
    <DashboardShell>
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-10">
        <div className="flex flex-wrap items-start justify-between gap-4 mb-8">
          <div>
            <Link href="/dashboard/facility/overview" className="text-slate-400 hover:text-white text-sm">
              {backArrow} {tf('overview_title')}
            </Link>
            <h1 className="text-2xl font-bold text-white mt-2">{tf('departments_title')}</h1>
            <p className="text-slate-400 text-sm mt-1">{tf('departments_subtitle')}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setShowCreate((v) => !v)}
              className="px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-sm font-medium"
            >
              {showCreate ? tf('close_panel') : tf('departments_add_btn')}
            </button>
            {departments.length === 0 && (
              <button
                type="button"
                onClick={() => void seedDefaults()}
                disabled={seeding}
                className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 border border-white/10 text-white text-sm font-medium disabled:opacity-50"
              >
                {seeding ? '...' : tf('departments_seed_btn')}
              </button>
            )}
            <Link
              href="/dashboard/facility/on-call"
              className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 border border-white/10 text-white text-sm"
            >
              {tf('on_call_link')}
            </Link>
            <Link
              href="/dashboard/facility/department-doctors"
              className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 border border-white/10 text-white text-sm"
            >
              {tf('dept_doctors_link')}
            </Link>
          </div>
        </div>

        {message && <p className="mb-4 text-sm text-teal-400">{message}</p>}
        {error && <p className="mb-4 text-sm text-red-400">{error}</p>}

        {showCreate && (
          <form
            onSubmit={(e) => void createDepartment(e)}
            className="mb-6 bg-white/[0.03] border border-teal-500/30 rounded-2xl p-5 space-y-4"
          >
            <h2 className="text-white font-semibold text-sm">{tf('departments_new_title')}</h2>
            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-slate-400 text-xs mb-1">{tf('departments_name_label')}</label>
                <input
                  value={form.name}
                  onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                  required
                  className="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-white text-sm"
                />
              </div>
              <div>
                <label className="block text-slate-400 text-xs mb-1">{tf('departments_name_en_label')}</label>
                <input
                  value={form.nameEn}
                  onChange={(e) => setForm((f) => ({ ...f, nameEn: e.target.value }))}
                  dir="ltr"
                  className="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-white text-sm"
                />
              </div>
              <div>
                <label className="block text-slate-400 text-xs mb-1">{tf('floor')}</label>
                <input
                  value={form.floor}
                  onChange={(e) => setForm((f) => ({ ...f, floor: e.target.value }))}
                  className="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-white text-sm"
                />
              </div>
              <div>
                <label className="block text-slate-400 text-xs mb-1">{tf('settings_phone')}</label>
                <input
                  value={form.phone}
                  onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))}
                  dir="ltr"
                  className="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-white text-sm"
                />
              </div>
            </div>
            <div>
              <label className="block text-slate-400 text-xs mb-1">{tf('departments_icon_label')}</label>
              <div className="flex flex-wrap gap-2">
                {DEPT_ICONS.map((ic) => (
                  <button
                    key={ic}
                    type="button"
                    onClick={() => setForm((f) => ({ ...f, icon: ic }))}
                    className={`w-9 h-9 rounded-lg border text-lg ${
                      form.icon === ic ? 'border-teal-500 bg-teal-500/20' : 'border-white/10 bg-white/5'
                    }`}
                  >
                    {ic}
                  </button>
                ))}
              </div>
            </div>
            <button
              type="submit"
              disabled={saving}
              className="w-full py-2.5 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-sm font-medium disabled:opacity-50"
            >
              {saving ? '...' : tf('save_btn')}
            </button>
          </form>
        )}

        {loading ? (
          <div className="flex justify-center py-16">
            <div className="animate-spin w-8 h-8 border-2 border-teal-500 border-t-transparent rounded-full" />
          </div>
        ) : departments.length === 0 ? (
          <div className="text-center py-16 bg-white/[0.03] border border-white/[0.08] rounded-2xl">
            <div className="mb-3 flex justify-center text-slate-400"><DashboardIcon name="hospital" className="w-10 h-10" /></div>
            <p className="text-slate-400 mb-4">{tf('departments_empty')}</p>
            <button
              type="button"
              onClick={() => void seedDefaults()}
              disabled={seeding}
              className="px-5 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-sm font-medium"
            >
              {tf('departments_seed_btn')}
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            {departments.map((d) => (
              <div
                key={d.id}
                className={`p-4 rounded-2xl border transition-all ${
                  d.isActive
                    ? 'bg-white/[0.03] border-white/[0.08]'
                    : 'bg-white/[0.02] border-white/[0.05] opacity-65'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="text-2xl">{d.icon ?? '🏥'}</span>
                    <div className="min-w-0">
                      <p className="text-white font-medium truncate">{d.name}</p>
                      <p className="text-slate-500 text-xs">
                        {d.floor ? `${tf('floor')}: ${d.floor} · ` : ''}
                        {d.phone ? <span className="inline-flex items-center gap-1 me-1"><DashboardIcon name="phone" className="w-3 h-3" /> {d.phone} ·</span> : null}
                        {tf('doctors_count_short', { count: d.doctorsCount })} ·{' '}
                        {tf('shifts_count', { count: d.shiftsCount })}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 flex-shrink-0">
                    <Link
                      href={`/dashboard/facility/department-doctors?department=${d.id}`}
                      className="px-3 py-1.5 rounded-lg text-xs font-medium border border-white/10 text-slate-300 bg-white/5 hover:bg-white/10"
                    >
                      {tf('dept_doctors_manage')}
                    </Link>
                    <button
                      type="button"
                      onClick={() => (editingId === d.id ? setEditingId(null) : startEdit(d))}
                      className="px-3 py-1.5 rounded-lg text-xs border border-white/10 text-slate-300 hover:bg-white/10"
                    >
                      {tf('edit_btn')}
                    </button>
                    <button
                      type="button"
                      onClick={() => void toggleActive(d.id, d.isActive)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-all ${
                        d.isActive
                          ? 'border-teal-500/30 text-teal-400 bg-teal-500/10'
                          : 'border-white/10 text-slate-400 bg-white/5'
                      }`}
                    >
                      {d.isActive ? tf('active') : tf('inactive')}
                    </button>
                    {confirmDeleteId === d.id ? (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => void deleteDepartment(d.id)}
                          className="px-2.5 py-1.5 rounded-lg bg-red-600 text-white text-xs"
                        >
                          {tf('confirm_remove')}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="px-2 py-1.5 text-slate-400 text-xs"
                        >
                          ✕
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(d.id)}
                        className="px-2.5 py-1.5 rounded-lg text-xs text-red-400 hover:bg-red-500/10"
                      >
                        {tf('on_call_delete')}
                      </button>
                    )}
                  </div>
                </div>

                {editingId === d.id && (
                  <div className="mt-4 pt-3 border-t border-white/10 grid sm:grid-cols-4 gap-2">
                    <input
                      value={editForm.name}
                      onChange={(e) => setEditForm((f) => ({ ...f, name: e.target.value }))}
                      placeholder={tf('departments_name_label')}
                      className="bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-white text-xs"
                    />
                    <input
                      value={editForm.floor}
                      onChange={(e) => setEditForm((f) => ({ ...f, floor: e.target.value }))}
                      placeholder={tf('floor')}
                      className="bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-white text-xs"
                    />
                    <input
                      value={editForm.phone}
                      onChange={(e) => setEditForm((f) => ({ ...f, phone: e.target.value }))}
                      placeholder={tf('settings_phone')}
                      dir="ltr"
                      className="bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-white text-xs"
                    />
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void saveEdit(d.id)}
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
