'use client'

import { useState, useEffect, useCallback } from 'react'
import { useTranslations } from 'next-intl'
import { Role } from '@prisma/client'
import DashboardShell from '@/components/dashboard/DashboardShell'
import { DashboardIcon } from '@/components/dashboard/DashboardIcon'
import { useRequireAuth } from '@/hooks/useRequireAuth'
import { useAppLocale } from '@/hooks/useAppLocale'
import { LAB_STATUS_STYLE } from '@/lib/labs/orders'

interface LabOrderRow {
  id: string
  orderCode: string
  tests: string[]
  clinicalNotes: string | null
  labNotes: string | null
  priority: 'ROUTINE' | 'URGENT' | 'PRE_SURGERY'
  status: 'ORDERED' | 'ACCEPTED' | 'IN_PROGRESS' | 'RESULT_UPLOADED' | 'REVIEWED' | 'CANCELLED'
  createdAt: string
  doctor: { firstName: string; lastName: string; specialization: string; city: string | null }
  client: { firstName: string; lastName: string; city: string | null; country: string }
  resultRecord: { id: string; title: string; fileUrl: string | null; type: string } | null
}

export default function FacilityLabsPage() {
  const { isLoading, isAuthenticated } = useRequireAuth({ roles: [Role.FACILITY] })
  const t = useTranslations('labOrders')
  const { dateLocale } = useAppLocale()

  const [orders, setOrders] = useState<LabOrderRow[]>([])
  const [filter, setFilter] = useState<'ALL' | 'ORDERED' | 'IN_PROGRESS' | 'RESULT_UPLOADED' | 'REVIEWED'>('ALL')
  const [loading, setLoading] = useState(true)
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)

  const [uploadOrder, setUploadOrder] = useState<LabOrderRow | null>(null)
  const [file, setFile] = useState<File | null>(null)
  const [recordType, setRecordType] = useState<'LAB_RESULT' | 'RADIOLOGY_REPORT'>('LAB_RESULT')
  const [labNotes, setLabNotes] = useState('')
  const [uploading, setUploading] = useState(false)

  const fetchOrders = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch('/api/lab-orders', { cache: 'no-store' })
      const data = await res.json()
      if (res.ok && Array.isArray(data.data)) setOrders(data.data)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (isAuthenticated) void fetchOrders()
  }, [isAuthenticated, fetchOrders])

  async function updateStatus(orderId: string, status: 'ACCEPTED' | 'IN_PROGRESS' | 'CANCELLED') {
    setMsg(null)
    const res = await fetch(`/api/lab-orders/${orderId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status }),
    })
    const data = await res.json()
    if (!res.ok || data.success === false) {
      setMsg({ type: 'err', text: data.error?.message ?? t('actionFailed') })
      return
    }
    setMsg({ type: 'ok', text: t('statusUpdated') })
    void fetchOrders()
  }

  async function handleUpload() {
    if (!uploadOrder || !file) {
      setMsg({ type: 'err', text: t('fileRequired') })
      return
    }
    setUploading(true)
    setMsg(null)
    try {
      const fd = new FormData()
      fd.append('file', file)
      fd.append('recordType', recordType)
      if (labNotes.trim()) fd.append('labNotes', labNotes.trim())
      const res = await fetch(`/api/lab-orders/${uploadOrder.id}/result`, {
        method: 'POST',
        body: fd,
      })
      const data = await res.json()
      if (!res.ok || data.success === false) {
        setMsg({ type: 'err', text: data.error?.message ?? t('actionFailed') })
        return
      }
      setUploadOrder(null)
      setFile(null)
      setLabNotes('')
      setMsg({ type: 'ok', text: t('resultUploaded') })
      void fetchOrders()
    } finally {
      setUploading(false)
    }
  }

  const visible = orders.filter((o) => {
    if (filter === 'ALL') return true
    if (filter === 'IN_PROGRESS') return o.status === 'ACCEPTED' || o.status === 'IN_PROGRESS'
    return o.status === filter
  })

  if (isLoading) {
    return (
      <DashboardShell>
        <div className="flex justify-center py-24">
          <div className="animate-spin w-8 h-8 border-2 border-cyan-500 border-t-transparent rounded-full" />
        </div>
      </DashboardShell>
    )
  }

  return (
    <DashboardShell>
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-10">
        <div className="mb-6">
          <h1 className="text-2xl font-bold text-white inline-flex items-center gap-2">
            <DashboardIcon name="flask" className="w-6 h-6 text-cyan-400" />
            {t('facilityTitle')}
          </h1>
          <p className="text-slate-400 text-sm mt-1">{t('facilitySubtitle')}</p>
        </div>

        {msg && (
          <div
            className={`mb-4 px-4 py-3 rounded-xl text-sm border ${
              msg.type === 'ok'
                ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-300'
                : 'bg-red-500/10 border-red-500/25 text-red-300'
            }`}
          >
            {msg.text}
          </div>
        )}

        <div className="flex flex-wrap gap-2 mb-6">
          {(['ALL', 'ORDERED', 'IN_PROGRESS', 'RESULT_UPLOADED', 'REVIEWED'] as const).map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => setFilter(k)}
              className={`px-3.5 py-1.5 rounded-lg text-xs border transition-all ${
                filter === k
                  ? 'bg-cyan-500/20 border-cyan-500/40 text-cyan-300'
                  : 'bg-white/5 border-white/10 text-slate-400 hover:text-white'
              }`}
            >
              {k === 'ALL' ? t('filterAll') : t(`statuses.${k}`)}
            </button>
          ))}
        </div>

        {loading ? (
          <div className="flex justify-center py-16">
            <div className="animate-spin w-8 h-8 border-2 border-cyan-500 border-t-transparent rounded-full" />
          </div>
        ) : visible.length === 0 ? (
          <div className="text-center py-16 bg-white/[0.03] border border-white/[0.08] rounded-2xl">
            <div className="mb-3 flex justify-center text-slate-400">
              <DashboardIcon name="inbox" className="w-10 h-10" />
            </div>
            <p className="text-slate-400 text-sm">{t('emptyFacilityOrders')}</p>
          </div>
        ) : (
          <div className="space-y-3">
            {visible.map((order) => (
              <div key={order.id} className="bg-white/[0.03] border border-white/[0.08] rounded-2xl p-5">
                <div className="flex flex-wrap items-start justify-between gap-3 mb-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 mb-1">
                      <span className="text-xs font-mono text-cyan-300">{order.orderCode}</span>
                      <span className={`text-xs px-2.5 py-0.5 rounded-full border ${LAB_STATUS_STYLE[order.status]}`}>
                        {t(`statuses.${order.status}`)}
                      </span>
                      <span className="text-xs px-2 py-0.5 rounded-full bg-white/5 border border-white/10 text-slate-300">
                        {t(`priorities.${order.priority}`)}
                      </span>
                    </div>
                    <p className="text-white font-semibold">
                      {order.client.firstName} {order.client.lastName}
                    </p>
                    <p className="text-slate-400 text-xs mt-0.5">
                      {t('orderedBy')}: {order.doctor.firstName} {order.doctor.lastName} ({order.doctor.specialization})
                    </p>
                  </div>
                  <span className="text-slate-500 text-xs">
                    {new Date(order.createdAt).toLocaleDateString(dateLocale)}
                  </span>
                </div>

                <div className="flex flex-wrap gap-1.5 mb-3">
                  {order.tests.map((test) => (
                    <span
                      key={test}
                      className="px-2.5 py-1 rounded-lg bg-cyan-500/10 border border-cyan-500/20 text-cyan-200 text-xs"
                    >
                      {test}
                    </span>
                  ))}
                </div>

                {order.clinicalNotes && (
                  <p className="text-slate-300 text-xs mb-3">{order.clinicalNotes}</p>
                )}

                <div className="flex flex-wrap items-center gap-2">
                  {order.status === 'ORDERED' && (
                    <button
                      type="button"
                      onClick={() => void updateStatus(order.id, 'ACCEPTED')}
                      className="px-3 py-1.5 rounded-lg bg-indigo-500/20 border border-indigo-500/35 text-indigo-300 text-xs hover:bg-indigo-500/30"
                    >
                      {t('acceptOrder')}
                    </button>
                  )}
                  {(order.status === 'ORDERED' || order.status === 'ACCEPTED') && (
                    <button
                      type="button"
                      onClick={() => void updateStatus(order.id, 'IN_PROGRESS')}
                      className="px-3 py-1.5 rounded-lg bg-amber-500/15 border border-amber-500/30 text-amber-300 text-xs hover:bg-amber-500/25"
                    >
                      {t('startProcessing')}
                    </button>
                  )}
                  {order.status !== 'REVIEWED' && order.status !== 'CANCELLED' && (
                    <button
                      type="button"
                      onClick={() => {
                        setUploadOrder(order)
                        setLabNotes(order.labNotes ?? '')
                      }}
                      className="px-3 py-1.5 rounded-lg bg-teal-500/20 border border-teal-500/35 text-teal-200 text-xs hover:bg-teal-500/30 inline-flex items-center gap-1.5"
                    >
                      <DashboardIcon name="file" className="w-3.5 h-3.5" />
                      {order.resultRecord ? t('replaceResult') : t('uploadResult')}
                    </button>
                  )}
                  {order.resultRecord?.fileUrl && (
                    <a
                      href={order.resultRecord.fileUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-3 py-1.5 rounded-lg bg-white/5 border border-white/15 text-slate-200 text-xs hover:bg-white/10"
                    >
                      {t('viewResult')}
                    </a>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        {uploadOrder && (
          <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
            <div className="w-full max-w-md rounded-2xl bg-[#0d1628] border border-white/15 p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-bold text-white">{t('uploadResult')}</h2>
                <button
                  type="button"
                  onClick={() => setUploadOrder(null)}
                  className="text-slate-400 hover:text-white"
                  aria-label="Close"
                >
                  <DashboardIcon name="x" className="w-5 h-5" />
                </button>
              </div>
              <p className="text-xs text-slate-400 font-mono">{uploadOrder.orderCode}</p>

              <label className="block">
                <span className="text-xs text-slate-400 mb-1 block">{t('resultTypeLabel')}</span>
                <select
                  value={recordType}
                  onChange={(e) => setRecordType(e.target.value as 'LAB_RESULT' | 'RADIOLOGY_REPORT')}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-900 border border-white/15 text-white text-sm"
                >
                  <option value="LAB_RESULT">{t('resultTypeLab')}</option>
                  <option value="RADIOLOGY_REPORT">{t('resultTypeRadiology')}</option>
                </select>
              </label>

              <label className="block">
                <span className="text-xs text-slate-400 mb-1 block">{t('fileLabel')}</span>
                <input
                  type="file"
                  accept="application/pdf,image/jpeg,image/png"
                  onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                  className="w-full text-xs text-slate-300"
                />
              </label>

              <label className="block">
                <span className="text-xs text-slate-400 mb-1 block">{t('labNotesLabel')}</span>
                <textarea
                  rows={3}
                  value={labNotes}
                  onChange={(e) => setLabNotes(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-white/5 border border-white/15 text-white text-sm"
                />
              </label>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setUploadOrder(null)}
                  className="px-4 py-2 rounded-xl bg-white/5 text-slate-300 text-sm"
                >
                  {t('cancel')}
                </button>
                <button
                  type="button"
                  disabled={uploading}
                  onClick={() => void handleUpload()}
                  className="px-5 py-2 rounded-xl bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white text-sm font-medium"
                >
                  {uploading ? t('saving') : t('uploadAndSend')}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </DashboardShell>
  )
}
