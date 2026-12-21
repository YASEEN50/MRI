'use client'
// src/app/owner/admins/[id]/page.tsx
import { useState, useEffect, useCallback } from 'react'
import { useTranslations } from 'next-intl'
import { useSession } from 'next-auth/react'
import { useRouter, useParams } from 'next/navigation'
import Navbar from '@/components/common/Navbar'
import Link from 'next/link'
import { useAppLocale } from '@/hooks/useAppLocale'
import { DashboardIcon } from '@/components/dashboard/DashboardIcon'

const CATEGORY_COLORS: Record<string,string> = {
  'التحقق':      '#6366f1',
  'المحتوى':     '#f59e0b',
  'المستخدمون':  '#3b82f6',
  'الدعم':       '#10b981',
  'التقارير':    '#8b5cf6',
  'المالية':     '#14b8a6',
  'الإدارة':     '#f97316',
}

const PERM_CATEGORY_KEYS: Record<string,string> = {
  'التحقق': 'verification',
  'المحتوى': 'content',
  'المستخدمون': 'users',
  'الدعم': 'support',
  'التقارير': 'reports',
  'المالية': 'finance',
  'الإدارة': 'management',
}

const PERM_LABEL_KEYS = new Set([
  'canApproveDoctor', 'canRejectDoctor', 'canApproveFacility', 'canViewVerification',
  'canModerateContent', 'canHideContent', 'canDeleteReviews', 'canBanUsers',
  'canViewUsers', 'canManageSupport', 'canViewAnalytics', 'canManageWithdrawals', 'canAssignTasks',
])

const PRIORITY_STYLES: Record<string,{bg:string,text:string}> = {
  LOW:    { bg:'rgba(100,116,139,0.15)', text:'#94a3b8' },
  MEDIUM: { bg:'rgba(59,130,246,0.15)',  text:'#60a5fa' },
  HIGH:   { bg:'rgba(245,158,11,0.15)',  text:'#fbbf24' },
  URGENT: { bg:'rgba(239,68,68,0.15)',   text:'#f87171' },
}

const TASK_STATUS_KEYS = new Set(['PENDING', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'])

export default function AdminDetailPage() {
  const { data: session, status } = useSession()
  const router = useRouter()
  const params = useParams()
  const adminId = params.id as string
  const tx = useTranslations('ownerAdminDetail')
  const { locale, dir, dateLocale } = useAppLocale()

  const [admin,       setAdmin]       = useState<any>(null)
  const [permissions, setPermissions] = useState<string[]>([])
  const [allPerms,    setAllPerms]    = useState<any[]>([])
  const [tasks,       setTasks]       = useState<any[]>([])
  const [tab,         setTab]         = useState<'permissions'|'tasks'>('permissions')
  const [loading,     setLoading]     = useState(true)
  const [saving,      setSaving]      = useState(false)
  const [msg,         setMsg]         = useState<{ type: 'ok' | 'err'; text: string } | null>(null)

  // New task form
  const [newTask, setNewTask] = useState({
    title: '', description: '', category: 'VERIFICATION',
    priority: 'MEDIUM', dueDate: '',
  })
  const [showTaskForm, setShowTaskForm] = useState(false)

  const fetchData = useCallback(async () => {
    setLoading(true)
    try {
      const [permRes, taskRes] = await Promise.all([
        fetch(`/api/admin/permissions?adminId=${adminId}`),
        fetch(`/api/admin/tasks?mine=false`),
      ])
      const [permData, taskData] = await Promise.all([permRes.json(), taskRes.json()])
      setPermissions(permData.data?.permissions ?? [])
      setAllPerms(permData.data?.allPermissions ?? [])
      // Filter tasks for this admin
      setTasks((taskData.data ?? []).filter((t: any) => t.assignedTo === adminId))
    } catch {}
    finally { setLoading(false) }
  }, [adminId])

  useEffect(() => {
    if (status === 'unauthenticated') { router.push('/login'); return }
    if (status === 'authenticated' && session?.user?.role !== 'OWNER') { router.push('/unauthorized'); return }
    if (status === 'authenticated') void fetchData()
  }, [status, session, router, fetchData])

  function togglePermission(key: string) {
    setPermissions(p =>
      p.includes(key) ? p.filter(x => x !== key) : [...p, key]
    )
  }

  async function savePermissions() {
    setSaving(true)
    try {
      const res  = await fetch('/api/admin/permissions', {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({ adminId, permissions }),
      })
      const data = await res.json()
      setMsg(
        !res.ok || data.success === false || data.data?.error
          ? { type: 'err', text: data.error?.message ?? data.data?.message ?? tx('permissionsSaved') }
          : { type: 'ok', text: tx('permissionsSaved') }
      )
      setTimeout(() => setMsg(null), 3000)
    } catch {}
    finally { setSaving(false) }
  }

  async function createTask() {
    if (!newTask.title) return
    setSaving(true)
    try {
      await fetch('/api/admin/tasks', {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({ ...newTask, assignedTo: adminId, dueDate: newTask.dueDate || undefined }),
      })
      setShowTaskForm(false)
      setNewTask({ title:'', description:'', category:'VERIFICATION', priority:'MEDIUM', dueDate:'' })
      setMsg({ type: 'ok', text: tx('taskAssigned') })
      setTimeout(() => setMsg(null), 3000)
      fetchData()
    } catch {}
    finally { setSaving(false) }
  }

  async function updateTaskStatus(taskId: string, newStatus: string) {
    await fetch(`/api/admin/tasks/${taskId}`, {
      method:  'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({ status: newStatus }),
    })
    fetchData()
  }

  // Group permissions by category
  const permsByCategory = allPerms.reduce((acc: any, p: any) => {
    if (!acc[p.category]) acc[p.category] = []
    acc[p.category].push(p)
    return acc
  }, {})

  if (loading) return (
    <div className="min-h-screen flex items-center justify-center" style={{background:'#0a0d14'}}>
      <div className="animate-spin w-8 h-8 border-2 border-emerald-500 border-t-transparent rounded-full" />
    </div>
  )

  return (
    <div className="min-h-screen" style={{background:'#0a0d14'}} dir={dir}>
      <Navbar locale={locale} />
      <div className="max-w-4xl mx-auto px-4 sm:px-6 py-8">

        {/* Breadcrumb */}
        <div className="flex items-center gap-2 mb-6 text-sm">
          <Link href="/owner" className="text-slate-500 hover:text-slate-300 transition-colors">{tx('breadcrumbDashboard')}</Link>
          <span className="text-slate-600">/</span>
          <Link href="/owner/assign-admin" className="text-slate-500 hover:text-slate-300 transition-colors">{tx('breadcrumbAdmins')}</Link>
          <span className="text-slate-600">/</span>
          <span className="text-white">{tx('breadcrumbCurrent')}</span>
        </div>

        {/* Header */}
        <div className="flex items-center gap-4 mb-6 p-5 rounded-2xl"
          style={{background:'rgba(255,255,255,0.03)',border:'1px solid rgba(255,255,255,0.08)'}}>
          <div className="w-14 h-14 rounded-2xl flex items-center justify-center text-indigo-300"
            style={{background:'rgba(99,102,241,0.15)',border:'1px solid rgba(99,102,241,0.25)'}}>
            <DashboardIcon name="shield" className="w-7 h-7" />
          </div>
          <div className="flex-1">
            <p className="text-white font-bold text-lg">{tx('adminTitle', { id: adminId.slice(0,8) })}</p>
            <div className="flex items-center gap-3 mt-1">
              <span className="text-xs px-2 py-0.5 rounded-full"
                style={{background:'rgba(16,185,129,0.15)',color:'#34d399',border:'1px solid rgba(16,185,129,0.2)'}}>
                {tx('activePermsBadge', { count: permissions.length })}
              </span>
              <span className="text-xs px-2 py-0.5 rounded-full"
                style={{background:'rgba(59,130,246,0.15)',color:'#60a5fa',border:'1px solid rgba(59,130,246,0.2)'}}>
                {tx('activeTasksBadge', { count: tasks.filter(t => t.status !== 'COMPLETED').length })}
              </span>
            </div>
          </div>
        </div>

        {msg && (
          <div className={`mb-4 px-4 py-3 rounded-xl text-sm border ${msg.type === 'ok' ? 'bg-emerald-500/10 border-emerald-500/20 text-emerald-400' : 'bg-red-500/10 border-red-500/20 text-red-400'}`}>
            {msg.text}
          </div>
        )}

        {/* Tabs */}
        <div className="flex gap-3 mb-6">
          {[
            { k:'permissions', label: tx('tabPermissions') },
            { k:'tasks',       label: tx('tabTasks') },
          ].map(t => (
            <button key={t.k} onClick={() => setTab(t.k as any)}
              className={`px-5 py-2.5 rounded-xl text-sm font-medium border transition-all
                ${tab === t.k ? 'bg-emerald-500/20 border-emerald-500/30 text-emerald-400' : 'bg-white/5 border-white/10 text-slate-400 hover:bg-white/10'}`}>
              {t.label}
            </button>
          ))}
        </div>

        {/* Permissions */}
        {tab === 'permissions' && (
          <div className="space-y-4">
            {Object.entries(permsByCategory).map(([cat, perms]: [string, any]) => (
              <div key={cat} className="rounded-2xl p-5"
                style={{background:'rgba(255,255,255,0.03)',border:'1px solid rgba(255,255,255,0.07)'}}>
                <h3 className="font-semibold mb-3 text-sm flex items-center gap-2"
                  style={{color: CATEGORY_COLORS[cat] ?? '#94a3b8'}}>
                  <span className="w-1 h-4 rounded-full inline-block" style={{background: CATEGORY_COLORS[cat]}} />
                  {PERM_CATEGORY_KEYS[cat] ? tx(`permCategories.${PERM_CATEGORY_KEYS[cat]}`) : cat}
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {perms.map((p: any) => {
                    const active = permissions.includes(p.key)
                    return (
                      <button key={p.key} onClick={() => togglePermission(p.key)}
                        className="flex items-center justify-between px-4 py-3 rounded-xl border transition-all text-start"
                        style={{
                          background: active ? `${CATEGORY_COLORS[cat]}15` : 'rgba(255,255,255,0.03)',
                          border:     active ? `1px solid ${CATEGORY_COLORS[cat]}40` : '1px solid rgba(255,255,255,0.07)',
                        }}>
                        <span className="text-sm" style={{color: active ? 'white' : '#64748b'}}>{PERM_LABEL_KEYS.has(p.key) ? tx(`permLabels.${p.key}`) : p.label}</span>
                        <div className={`w-5 h-5 rounded-full border-2 flex items-center justify-center transition-all flex-shrink-0`}
                          style={{
                            background:   active ? CATEGORY_COLORS[cat] : 'transparent',
                            borderColor:  active ? CATEGORY_COLORS[cat] : '#475569',
                          }}>
                          {active && <span className="text-white text-xs">✓</span>}
                        </div>
                      </button>
                    )
                  })}
                </div>
              </div>
            ))}

            <button onClick={savePermissions} disabled={saving}
              className="w-full py-3.5 rounded-xl text-white font-semibold text-sm transition-all disabled:opacity-50"
              style={{background:'linear-gradient(135deg,#6366f1,#8b5cf6)'}}>
              {saving ? tx('saving') : tx('savePermissionsBtn', { count: permissions.length })}
            </button>
          </div>
        )}

        {/* Tasks */}
        {tab === 'tasks' && (
          <div className="space-y-4">
            <button onClick={() => setShowTaskForm(!showTaskForm)}
              className="w-full py-3 rounded-2xl text-sm font-medium border-2 border-dashed transition-all"
              style={{borderColor:'rgba(16,185,129,0.3)',color:'#34d399',background:'rgba(16,185,129,0.05)'}}>
              {tx('addTaskBtn')}
            </button>

            {showTaskForm && (
              <div className="rounded-2xl p-5 space-y-4"
                style={{background:'rgba(16,185,129,0.05)',border:'1px solid rgba(16,185,129,0.2)'}}>
                <h3 className="text-white font-semibold text-sm">{tx('newTaskTitle')}</h3>
                <input value={newTask.title} onChange={e => setNewTask(p=>({...p,title:e.target.value}))}
                  placeholder={tx('taskTitlePlaceholder')}
                  className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-white text-sm focus:outline-none focus:border-emerald-500/50" />
                <textarea value={newTask.description} onChange={e => setNewTask(p=>({...p,description:e.target.value}))}
                  placeholder={tx('taskDescPlaceholder')} rows={3}
                  className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-white text-sm focus:outline-none focus:border-emerald-500/50 resize-none" />
                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label className="text-slate-400 text-xs mb-1 block">{tx('categoryLabel')}</label>
                    <select value={newTask.category} onChange={e => setNewTask(p=>({...p,category:e.target.value}))}
                      className="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-white text-sm focus:outline-none">
                      {['VERIFICATION','MODERATION','SUPPORT','OTHER'].map(c => (
                        <option key={c} value={c} className="bg-slate-900">
                          {tx(`taskCategories.${c}`)}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="text-slate-400 text-xs mb-1 block">{tx('priorityLabel')}</label>
                    <select value={newTask.priority} onChange={e => setNewTask(p=>({...p,priority:e.target.value}))}
                      className="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-white text-sm focus:outline-none">
                      {Object.keys(PRIORITY_STYLES).map(k => (
                        <option key={k} value={k} className="bg-slate-900">{tx(`priorities.${k}`)}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="text-slate-400 text-xs mb-1 block">{tx('dueDateLabel')}</label>
                    <input type="date" value={newTask.dueDate} onChange={e => setNewTask(p=>({...p,dueDate:e.target.value}))}
                      className="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-white text-sm focus:outline-none" />
                  </div>
                </div>
                <div className="flex gap-3">
                  <button onClick={createTask} disabled={saving || !newTask.title}
                    className="flex-1 py-2.5 rounded-xl text-sm font-medium text-white disabled:opacity-50 transition-all"
                    style={{background:'linear-gradient(135deg,#10b981,#0891b2)'}}>
                    {saving ? tx('saving') : tx('assignTaskBtn')}
                  </button>
                  <button onClick={() => setShowTaskForm(false)}
                    className="flex-1 py-2.5 rounded-xl text-sm font-medium text-slate-300 border border-white/10 bg-white/5">
                    {tx('cancelBtn')}
                  </button>
                </div>
              </div>
            )}

            {tasks.length === 0 ? (
              <div className="text-center py-12 rounded-2xl" style={{background:'rgba(255,255,255,0.02)',border:'1px solid rgba(255,255,255,0.06)'}}>
                <div className="mb-2 flex justify-center text-slate-400"><DashboardIcon name="clipboard" className="w-8 h-8" /></div>
                <p className="text-slate-500 text-sm">{tx('noTasks')}</p>
              </div>
            ) : tasks.map(task => (
              <div key={task.id} className="rounded-2xl p-4"
                style={{background:'rgba(255,255,255,0.03)',border:'1px solid rgba(255,255,255,0.07)'}}>
                <div className="flex items-start justify-between gap-3 mb-2">
                  <div className="flex-1">
                    <div className="flex items-center gap-2 mb-1">
                      <span className="text-xs px-2 py-0.5 rounded-full"
                        style={{background: PRIORITY_STYLES[task.priority]?.bg, color: PRIORITY_STYLES[task.priority]?.text}}>
                        {PRIORITY_STYLES[task.priority] ? tx(`priorities.${task.priority}`) : task.priority}
                      </span>
                      <span className="text-slate-500 text-xs">{task.category}</span>
                    </div>
                    <p className="text-white font-medium text-sm">{task.title}</p>
                    {task.description && <p className="text-slate-400 text-xs mt-1 line-clamp-2">{task.description}</p>}
                    {task.dueDate && (
                      <p className="text-slate-500 text-xs mt-1 inline-flex items-center gap-1">
                        <DashboardIcon name="calendar" className="w-3.5 h-3.5" /> {new Date(task.dueDate).toLocaleDateString(dateLocale)}
                      </p>
                    )}
                  </div>
                  <span className="text-xs text-slate-400 flex-shrink-0">{TASK_STATUS_KEYS.has(task.status) ? tx(`taskStatus.${task.status}`) : task.status}</span>
                </div>
                {task.status !== 'COMPLETED' && task.status !== 'CANCELLED' && (
                  <div className="flex gap-2 mt-3 pt-3 border-t border-white/5">
                    {task.status === 'PENDING' && (
                      <button onClick={() => updateTaskStatus(task.id,'IN_PROGRESS')}
                        className="text-xs px-3 py-1.5 rounded-lg border transition-all"
                        style={{background:'rgba(59,130,246,0.1)',border:'1px solid rgba(59,130,246,0.2)',color:'#60a5fa'}}>
                        {tx('markInProgressBtn')}
                      </button>
                    )}
                    <button onClick={() => updateTaskStatus(task.id,'COMPLETED')}
                      className="text-xs px-3 py-1.5 rounded-lg border transition-all"
                      style={{background:'rgba(16,185,129,0.1)',border:'1px solid rgba(16,185,129,0.2)',color:'#34d399'}}>
                      {tx('markCompleteBtn')}
                    </button>
                    <button onClick={() => updateTaskStatus(task.id,'CANCELLED')}
                      className="text-xs px-3 py-1.5 rounded-lg border transition-all"
                      style={{background:'rgba(239,68,68,0.1)',border:'1px solid rgba(239,68,68,0.2)',color:'#f87171'}}>
                      {tx('cancelBtn')}
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
