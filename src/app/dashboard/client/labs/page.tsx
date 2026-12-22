'use client'

import { useState, useEffect, useCallback } from 'react'
import { useTranslations } from 'next-intl'
import { useSession } from 'next-auth/react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import DashboardShell from '@/components/dashboard/DashboardShell'
import { DashboardIcon } from '@/components/dashboard/DashboardIcon'
import { useAppLocale } from '@/hooks/useAppLocale'
import { LAB_STATUS_STYLE } from '@/lib/labs/orders'
import { buildLabCountryOptions } from '@/lib/labs/countries'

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
  facility: { id: string; name: string; city: string; country: string; address: string; phone: string | null } | null
  resultRecord: { id: string; title: string; fileUrl: string | null; type: string } | null
}

interface LabDirectoryItem {
  id: string
  name: string
  country: string
  city: string
  address: string
  phone: string | null
}

export default function ClientLabsPage() {
  const { status } = useSession()
  const router = useRouter()
  const t = useTranslations('labOrders')
  const { dateLocale } = useAppLocale()

  const [orders, setOrders] = useState<LabOrderRow[]>([])
  const [labs, setLabs] = useState<LabDirectoryItem[]>([])
  const [loading, setLoading] = useState(true)
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)

  const [assignOrder, setAssignOrder] = useState<LabOrderRow | null>(null)
  const [selectedLabId, setSelectedLabId] = useState('')
  const [labCountryFilter, setLabCountryFilter] = useState('')
  const [labSearchFilter, setLabSearchFilter] = useState('')
  const [uploadOrder, setUploadOrder] = useState<LabOrderRow | null>(null)
  const [file, setFile] = useState<File | null>(null)
  const [uploading, setUploading] = useState(false)

  const fetchAll = useCallback(async () => {
    setLoading(true)
    try {
      const [ordRes, labRes] = await Promise.all([
        fetch('/api/lab-orders?as=patient', { cache: 'no-store' }),
        fetch('/api/labs/directory', { cache: 'no-store' }),
      ])
      const [ordData, labData] = await Promise.all([ordRes.json(), labRes.json()])
      if (ordRes.ok && Array.isArray(ordData.data)) setOrders(ordData.data)
      if (labRes.ok && Array.isArray(labData.data)) setLabs(labData.data)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (status === 'unauthenticated') {
      router.push('/login')
      return
    }
    if (status === 'authenticated') void fetchAll()
  }, [status, router, fetchAll])

  async function handleAssignLab() {
    if (!assignOrder || !selectedLabId) return
    setMsg(null)
    const res = await fetch(`/api/lab-orders/${assignOrder.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ facilityId: selectedLabId }),
    })
    const data = await res.json()
    if (!res.ok || data.success === false) {
      setMsg({ type: 'err', text: data.error?.message ?? t('actionFailed') })
      return
    }
    setAssignOrder(null)
    setSelectedLabId('')
    setMsg({ type: 'ok', text: t('labAssigned') })
    void fetchAll()
  }

  async function handleSelfUpload() {
    if (!uploadOrder || !file) {
      setMsg({ type: 'err', text: t('fileRequired') })
      return
    }
    setUploading(true)
    setMsg(null)
    try {
      const fd = new FormData()
      fd.append('file', file)
      fd.append('recordType', 'LAB_RESULT')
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
      setMsg({ type: 'ok', text: t('resultUploaded') })
      void fetchAll()
    } finally {
      setUploading(false)
    }
  }

  const labCountryCounts = Array.from(
    labs.reduce((acc, lab) => {
      const code = (lab.country || '').toUpperCase()
      if (code) acc.set(code, (acc.get(code) ?? 0) + 1)
      return acc
    }, new Map<string, number>()),
  ).map(([code, count]) => ({ code, count }))

  const filteredLabs = labs.filter((l) => {
    if (labCountryFilter && l.country.toUpperCase() !== labCountryFilter) return false
    if (labSearchFilter.trim()) {
      const q = labSearchFilter.trim().toLowerCase()
      const hay = `${l.name} ${l.city} ${l.address}`.toLowerCase()
      if (!hay.includes(q)) return false
    }
    return true
  })

  return (
    <DashboardShell>
      <div className="max-w-4xl mx-auto px-4 sm:px-6 py-10">
        <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
          <div>
            <h1 className="text-2xl font-bold text-white inline-flex items-center gap-2">
              <DashboardIcon name="flask" className="w-6 h-6 text-cyan-400" />
              {t('clientTitle')}
            </h1>
            <p className="text-slate-400 text-sm mt-1">{t('clientSubtitle')}</p>
          </div>
          <Link
            href="/dashboard/client/medical-records"
            className="px-4 py-2 rounded-xl bg-white/5 border border-white/10 text-slate-200 text-xs hover:bg-white/10"
          >
            {t('backToRecords')}
          </Link>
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

        {loading ? (
          <div className="flex justify-center py-16">
            <div className="animate-spin w-8 h-8 border-2 border-cyan-500 border-t-transparent rounded-full" />
          </div>
        ) : orders.length === 0 ? (
          <div className="text-center py-16 bg-white/[0.03] border border-white/[0.08] rounded-2xl">
            <div className="mb-3 flex justify-center text-slate-400">
              <DashboardIcon name="flask" className="w-10 h-10" />
            </div>
            <p className="text-slate-400 text-sm">{t('emptyClientOrders')}</p>
          </div>
        ) : (
          <div className="space-y-3">
            {orders.map((order) => (
              <div key={order.id} className="bg-white/[0.03] border border-white/[0.08] rounded-2xl p-5">
                <div className="flex flex-wrap items-start justify-between gap-3 mb-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 mb-1">
                      <span className="text-xs font-mono text-cyan-300">{order.orderCode}</span>
                      <span className={`text-xs px-2.5 py-0.5 rounded-full border ${LAB_STATUS_STYLE[order.status]}`}>
                        {t(`statuses.${order.status}`)}
                      </span>
                    </div>
                    <p className="text-white font-semibold">
                      {t('orderedBy')}: {order.doctor.firstName} {order.doctor.lastName}
                    </p>
                    {order.facility ? (
                      <p className="text-slate-400 text-xs mt-1">
                        {order.facility.name} — {order.facility.city}, {order.facility.country}
                        {order.facility.phone ? ` · ${order.facility.phone}` : ''}
                      </p>
                    ) : (
                      <p className="text-amber-300 text-xs mt-1">{t('noLabAssigned')}</p>
                    )}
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
                      onClick={() => {
                        setAssignOrder(order)
                        setSelectedLabId(order.facility?.id ?? '')
                      }}
                      className="px-3 py-1.5 rounded-lg bg-cyan-500/15 border border-cyan-500/30 text-cyan-300 text-xs hover:bg-cyan-500/25"
                    >
                      {order.facility ? t('changeLab') : t('chooseLab')}
                    </button>
                  )}
                  {(order.status === 'ORDERED' || order.status === 'ACCEPTED' || order.status === 'IN_PROGRESS') && (
                    <button
                      type="button"
                      onClick={() => setUploadOrder(order)}
                      className="px-3 py-1.5 rounded-lg bg-teal-500/15 border border-teal-500/30 text-teal-300 text-xs hover:bg-teal-500/25"
                    >
                      {t('uploadResult')}
                    </button>
                  )}
                  {order.resultRecord?.fileUrl && (
                    <a
                      href={order.resultRecord.fileUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-3 py-1.5 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-xs hover:bg-emerald-500/25"
                    >
                      {t('viewResult')}
                    </a>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        {assignOrder && (
          <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
            <div className="w-full max-w-md rounded-2xl bg-[#0d1628] border border-white/15 p-6 space-y-4">
              <h2 className="text-lg font-bold text-white">{t('chooseLab')}</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <select
                  value={labCountryFilter}
                  onChange={(e) => setLabCountryFilter(e.target.value)}
                  aria-label={t('filterCountry')}
                  className="px-3 py-2 rounded-xl bg-slate-900 border border-white/15 text-white text-xs"
                >
                  <option value="">{t('allCountries')}</option>
                  {buildLabCountryOptions(dateLocale, labCountryCounts)
                    .filter((o) => (o.count ?? 0) > 0)
                    .map((opt) => (
                      <option key={opt.code} value={opt.code} className="bg-slate-900">
                        {opt.label} ({opt.code}) — {opt.count}
                      </option>
                    ))}
                </select>
                <input
                  value={labSearchFilter}
                  onChange={(e) => setLabSearchFilter(e.target.value)}
                  placeholder={t('filterCity')}
                  className="px-3 py-2 rounded-xl bg-white/5 border border-white/15 text-white text-xs"
                />
              </div>
              <select
                value={selectedLabId}
                onChange={(e) => setSelectedLabId(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-900 border border-white/15 text-white text-sm"
              >
                <option value="">{t('chooseOption')}</option>
                {filteredLabs.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name} ({l.city}, {l.country})
                  </option>
                ))}
              </select>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setAssignOrder(null)} className="px-4 py-2 rounded-xl bg-white/5 text-slate-300 text-sm">
                  {t('cancel')}
                </button>
                <button
                  type="button"
                  disabled={!selectedLabId}
                  onClick={() => void handleAssignLab()}
                  className="px-5 py-2 rounded-xl bg-cyan-600 disabled:opacity-50 text-white text-sm font-medium"
                >
                  {t('confirmLab')}
                </button>
              </div>
            </div>
          </div>
        )}

        {uploadOrder && (
          <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
            <div className="w-full max-w-md rounded-2xl bg-[#0d1628] border border-white/15 p-6 space-y-4">
              <h2 className="text-lg font-bold text-white">{t('uploadResult')}</h2>
              <input
                type="file"
                accept="application/pdf,image/jpeg,image/png"
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                className="w-full text-xs text-slate-300"
              />
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setUploadOrder(null)} className="px-4 py-2 rounded-xl bg-white/5 text-slate-300 text-sm">
                  {t('cancel')}
                </button>
                <button
                  type="button"
                  disabled={uploading}
                  onClick={() => void handleSelfUpload()}
                  className="px-5 py-2 rounded-xl bg-teal-600 disabled:opacity-50 text-white text-sm font-medium"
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
