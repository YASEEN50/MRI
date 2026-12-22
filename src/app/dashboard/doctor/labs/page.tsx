'use client'

import { useState, useEffect, useCallback } from 'react'
import { useTranslations } from 'next-intl'
import { Role } from '@prisma/client'
import DashboardShell from '@/components/dashboard/DashboardShell'
import { DashboardIcon } from '@/components/dashboard/DashboardIcon'
import { useRequireAuth } from '@/hooks/useRequireAuth'
import { useAppLocale } from '@/hooks/useAppLocale'
import { LAB_STATUS_STYLE } from '@/lib/labs/orders'
import { buildLabCountryOptions } from '@/lib/labs/countries'

interface LabDirectoryItem {
  id: string
  name: string
  type: string
  country: string
  city: string
  address: string
  phone: string | null
  averageRating: number
  isPartner: boolean
}

interface LabOrderRow {
  id: string
  orderCode: string
  tests: string[]
  clinicalNotes: string | null
  labNotes: string | null
  priority: 'ROUTINE' | 'URGENT' | 'PRE_SURGERY'
  status: 'ORDERED' | 'ACCEPTED' | 'IN_PROGRESS' | 'RESULT_UPLOADED' | 'REVIEWED' | 'CANCELLED'
  createdAt: string
  client: { firstName: string; lastName: string; city: string | null; country: string }
  facility: { id: string; name: string; city: string; country: string; phone: string | null } | null
  resultRecord: { id: string; title: string; fileUrl: string | null; type: string } | null
}

interface PatientOption {
  clientId: string
  name: string
}

const QUICK_TESTS = ['CBC', 'HbA1c', 'Lipid Panel', 'TSH', 'Vitamin D', 'CRP', 'CT Chest', 'MRI Brain']

export default function DoctorLabsPage() {
  const { isLoading, isAuthenticated } = useRequireAuth({ roles: [Role.DOCTOR] })
  const t = useTranslations('labOrders')
  const { dateLocale } = useAppLocale()

  const [tab, setTab] = useState<'orders' | 'partners'>('orders')
  const [orders, setOrders] = useState<LabOrderRow[]>([])
  const [labs, setLabs] = useState<LabDirectoryItem[]>([])
  const [patients, setPatients] = useState<PatientOption[]>([])
  const [loading, setLoading] = useState(true)
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)

  // Filters
  const [countryFilter, setCountryFilter] = useState('')
  const [cityFilter, setCityFilter] = useState('')
  const [searchFilter, setSearchFilter] = useState('')
  const [partnersOnly, setPartnersOnly] = useState(false)
  const [countryCounts, setCountryCounts] = useState<Array<{ code: string; count: number }>>([])

  // New Order Modal
  const [showNew, setShowNew] = useState(false)
  const [clientUserId, setClientUserId] = useState('')
  const [facilityId, setFacilityId] = useState('')
  const [priority, setPriority] = useState<'ROUTINE' | 'URGENT' | 'PRE_SURGERY'>('ROUTINE')
  const [testsInput, setTestsInput] = useState('')
  const [clinicalNotes, setClinicalNotes] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const fetchOrders = useCallback(async () => {
    const res = await fetch('/api/lab-orders', { cache: 'no-store' })
    const data = await res.json()
    if (res.ok && Array.isArray(data.data)) setOrders(data.data)
  }, [])

  const fetchLabs = useCallback(async () => {
    const params = new URLSearchParams()
    if (countryFilter.trim()) params.set('country', countryFilter.trim().toUpperCase())
    if (cityFilter.trim()) params.set('city', cityFilter.trim())
    if (searchFilter.trim()) params.set('q', searchFilter.trim())
    if (partnersOnly) params.set('partnersOnly', 'true')
    const res = await fetch(`/api/labs/directory?${params.toString()}`, { cache: 'no-store' })
    const data = await res.json()
    if (res.ok && Array.isArray(data.data)) setLabs(data.data)
  }, [countryFilter, cityFilter, searchFilter, partnersOnly])

  const fetchPatients = useCallback(async () => {
    const res = await fetch('/api/referrals/clients', { cache: 'no-store' })
    const data = await res.json()
    if (res.ok && Array.isArray(data.data)) setPatients(data.data)
  }, [])

  useEffect(() => {
    if (!isAuthenticated) return
    setLoading(true)
    const fetchCountries = async () => {
      const res = await fetch('/api/labs/directory?countriesOnly=true', { cache: 'no-store' })
      const data = await res.json()
      if (res.ok && Array.isArray(data.data)) setCountryCounts(data.data)
    }
    Promise.all([fetchOrders(), fetchLabs(), fetchPatients(), fetchCountries()])
      .catch(() => {})
      .finally(() => setLoading(false))
  }, [isAuthenticated, fetchOrders, fetchLabs, fetchPatients])

  async function handleTogglePartner(lab: LabDirectoryItem) {
    setMsg(null)
    if (lab.isPartner) {
      const res = await fetch(`/api/labs/partners/${lab.id}`, { method: 'DELETE' })
      if (res.ok) {
        setMsg({ type: 'ok', text: t('partnerRemoved') })
        void fetchLabs()
      }
    } else {
      const res = await fetch('/api/labs/partners', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ labFacilityId: lab.id }),
      })
      const data = await res.json()
      if (res.ok) {
        setMsg({ type: 'ok', text: t('partnerAdded') })
        void fetchLabs()
      } else {
        setMsg({ type: 'err', text: data.error?.message ?? t('actionFailed') })
      }
    }
  }

  async function handleCreateOrder() {
    const tests = testsInput
      .split(/[\n,،]+/)
      .map((s) => s.trim())
      .filter(Boolean)
    if (!clientUserId || tests.length === 0) {
      setMsg({ type: 'err', text: t('validationOrder') })
      return
    }
    setSubmitting(true)
    setMsg(null)
    try {
      const res = await fetch('/api/lab-orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientUserId,
          facilityId: facilityId || null,
          tests,
          clinicalNotes: clinicalNotes.trim() || undefined,
          priority,
        }),
      })
      const data = await res.json()
      if (!res.ok || data.success === false) {
        setMsg({ type: 'err', text: data.error?.message ?? t('actionFailed') })
        return
      }
      setShowNew(false)
      setClientUserId('')
      setFacilityId('')
      setTestsInput('')
      setClinicalNotes('')
      setPriority('ROUTINE')
      setMsg({ type: 'ok', text: t('orderCreated') })
      void fetchOrders()
    } finally {
      setSubmitting(false)
    }
  }

  async function handleStatus(orderId: string, status: 'REVIEWED' | 'CANCELLED') {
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
    setMsg({ type: 'ok', text: status === 'REVIEWED' ? t('markedReviewed') : t('orderCancelled') })
    void fetchOrders()
  }

  if (isLoading) {
    return (
      <DashboardShell>
        <div className="flex justify-center py-24">
          <div className="animate-spin w-8 h-8 border-2 border-emerald-500 border-t-transparent rounded-full" />
        </div>
      </DashboardShell>
    )
  }

  return (
    <DashboardShell>
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-10">
        <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
          <div>
            <h1 className="text-2xl font-bold text-white inline-flex items-center gap-2">
              <DashboardIcon name="flask" className="w-6 h-6 text-cyan-400" />
              {t('doctorTitle')}
            </h1>
            <p className="text-slate-400 text-sm mt-1">{t('doctorSubtitle')}</p>
          </div>
          <button
            type="button"
            onClick={() => setShowNew(true)}
            className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-cyan-500 to-teal-600 hover:from-cyan-400 hover:to-teal-500 text-white text-sm font-medium transition-all"
          >
            {t('newOrderBtn')}
          </button>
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

        <div className="flex gap-2 mb-6 p-1 bg-white/5 rounded-xl w-fit">
          {(['orders', 'partners'] as const).map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => setTab(k)}
              className={`px-4 py-2 rounded-lg text-sm font-medium transition-all ${
                tab === k ? 'bg-cyan-600 text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              {k === 'orders' ? `${t('tabOrders')} (${orders.length})` : t('tabPartners')}
            </button>
          ))}
        </div>

        {loading ? (
          <div className="flex justify-center py-16">
            <div className="animate-spin w-8 h-8 border-2 border-cyan-500 border-t-transparent rounded-full" />
          </div>
        ) : tab === 'orders' ? (
          orders.length === 0 ? (
            <div className="text-center py-16 bg-white/[0.03] border border-white/[0.08] rounded-2xl">
              <div className="mb-3 flex justify-center text-slate-400">
                <DashboardIcon name="flask" className="w-10 h-10" />
              </div>
              <p className="text-slate-400 text-sm">{t('emptyDoctorOrders')}</p>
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
                        <span className="text-xs px-2 py-0.5 rounded-full bg-white/5 border border-white/10 text-slate-300">
                          {t(`priorities.${order.priority}`)}
                        </span>
                      </div>
                      <p className="text-white font-semibold">
                        {order.client.firstName} {order.client.lastName}
                        <span className="text-slate-500 text-xs ms-2">
                          ({order.client.city ? `${order.client.city}, ` : ''}{order.client.country})
                        </span>
                      </p>
                      <p className="text-slate-400 text-xs mt-1">
                        {order.facility
                          ? `${order.facility.name} — ${order.facility.city}, ${order.facility.country}`
                          : t('noLabAssigned')}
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
                    <p className="text-slate-300 text-xs mb-2">{order.clinicalNotes}</p>
                  )}
                  {order.labNotes && (
                    <p className="text-teal-300 text-xs mb-3">{t('labNotesLabel')}: {order.labNotes}</p>
                  )}

                  <div className="flex flex-wrap items-center gap-2">
                    {order.resultRecord?.fileUrl && (
                      <a
                        href={order.resultRecord.fileUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-3 py-1.5 rounded-lg bg-teal-500/15 border border-teal-500/30 text-teal-300 text-xs hover:bg-teal-500/25 inline-flex items-center gap-1.5"
                      >
                        <DashboardIcon name="file" className="w-3.5 h-3.5" />
                        {t('viewResult')}
                      </a>
                    )}
                    {order.status === 'RESULT_UPLOADED' && (
                      <button
                        type="button"
                        onClick={() => void handleStatus(order.id, 'REVIEWED')}
                        className="px-3 py-1.5 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-xs hover:bg-emerald-500/25"
                      >
                        {t('markReviewed')}
                      </button>
                    )}
                    {(order.status === 'ORDERED' || order.status === 'ACCEPTED' || order.status === 'IN_PROGRESS') && (
                      <button
                        type="button"
                        onClick={() => void handleStatus(order.id, 'CANCELLED')}
                        className="px-3 py-1.5 rounded-lg bg-red-500/10 border border-red-500/25 text-red-300 text-xs hover:bg-red-500/20"
                      >
                        {t('cancelOrder')}
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )
        ) : (
          <div>
            <div className="space-y-3 mb-5">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <select
                  value={countryFilter}
                  onChange={(e) => setCountryFilter(e.target.value)}
                  aria-label={t('filterCountry')}
                  className="px-3.5 py-2.5 rounded-xl bg-slate-900 border border-white/10 text-white text-sm"
                >
                  <option value="">{t('allCountries')}</option>
                  {buildLabCountryOptions(dateLocale, countryCounts).map((opt) => (
                    <option key={opt.code} value={opt.code} className="bg-slate-900">
                      {opt.label} ({opt.code}){opt.count ? ` — ${opt.count}` : ''}
                    </option>
                  ))}
                </select>
                <input
                  value={cityFilter}
                  onChange={(e) => setCityFilter(e.target.value)}
                  placeholder={t('filterCity')}
                  className="px-3.5 py-2.5 rounded-xl bg-white/5 border border-white/10 text-white text-sm"
                />
                <div className="flex gap-2">
                  <input
                    value={searchFilter}
                    onChange={(e) => setSearchFilter(e.target.value)}
                    placeholder={t('filterSearch')}
                    className="flex-1 px-3.5 py-2.5 rounded-xl bg-white/5 border border-white/10 text-white text-sm"
                  />
                  <button
                    type="button"
                    onClick={() => void fetchLabs()}
                    className="px-4 py-2.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-sm"
                  >
                    <DashboardIcon name="search" className="w-4 h-4" />
                  </button>
                </div>
              </div>
              <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={partnersOnly}
                  onChange={(e) => setPartnersOnly(e.target.checked)}
                  className="rounded border-white/20 bg-white/5 text-emerald-500"
                />
                <span>{t('partnersOnlyFilter')}</span>
              </label>
            </div>

            {labs.length === 0 ? (
              <div className="text-center py-12 bg-white/[0.03] border border-white/[0.08] rounded-2xl text-slate-400 text-sm">
                {t('emptyDirectory')}
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {labs.map((lab) => (
                  <div
                    key={lab.id}
                    className="bg-white/[0.03] border border-white/[0.08] rounded-2xl p-4 flex flex-col justify-between gap-3"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-white font-semibold">{lab.name}</p>
                        {lab.isPartner && (
                          <span className="text-[11px] px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-300">
                            {t('partnerBadge')}
                          </span>
                        )}
                      </div>
                      <p className="text-slate-400 text-xs mt-1 inline-flex items-center gap-1">
                        <DashboardIcon name="pin" className="w-3.5 h-3.5" />
                        {lab.city}, {lab.country} · {lab.type}
                      </p>
                      <p className="text-slate-500 text-xs mt-0.5">{lab.address}</p>
                      {lab.phone && (
                        <p className="text-slate-400 text-xs mt-1" dir="ltr">{lab.phone}</p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleTogglePartner(lab)}
                      className={`w-full py-2 rounded-xl text-xs font-medium border transition-all ${
                        lab.isPartner
                          ? 'bg-red-500/10 border-red-500/25 text-red-300 hover:bg-red-500/20'
                          : 'bg-cyan-500/15 border-cyan-500/30 text-cyan-300 hover:bg-cyan-500/25'
                      }`}
                    >
                      {lab.isPartner ? t('removePartner') : t('addPartner')}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {showNew && (
          <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
            <div className="w-full max-w-lg rounded-2xl bg-[#0d1628] border border-white/15 p-6 space-y-4 max-h-[90vh] overflow-y-auto">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-bold text-white">{t('newOrderBtn')}</h2>
                <button
                  type="button"
                  onClick={() => setShowNew(false)}
                  className="text-slate-400 hover:text-white"
                  aria-label="Close"
                >
                  <DashboardIcon name="x" className="w-5 h-5" />
                </button>
              </div>

              <label className="block">
                <span className="text-xs text-slate-400 mb-1 block">{t('selectPatient')}</span>
                <select
                  value={clientUserId}
                  onChange={(e) => setClientUserId(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-900 border border-white/15 text-white text-sm"
                >
                  <option value="">{t('chooseOption')}</option>
                  {patients.map((p) => (
                    <option key={p.clientId} value={p.clientId}>{p.name}</option>
                  ))}
                </select>
              </label>

              <label className="block">
                <span className="text-xs text-slate-400 mb-1 block">{t('selectLab')}</span>
                <select
                  value={facilityId}
                  onChange={(e) => setFacilityId(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-900 border border-white/15 text-white text-sm"
                >
                  <option value="">{t('letPatientChoose')}</option>
                  {labs.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.isPartner ? '★ ' : ''}{l.name} ({l.city}, {l.country})
                    </option>
                  ))}
                </select>
              </label>

              <label className="block">
                <span className="text-xs text-slate-400 mb-1 block">{t('priorityLabel')}</span>
                <select
                  value={priority}
                  onChange={(e) => setPriority(e.target.value as 'ROUTINE' | 'URGENT' | 'PRE_SURGERY')}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-900 border border-white/15 text-white text-sm"
                >
                  <option value="ROUTINE">{t('priorities.ROUTINE')}</option>
                  <option value="URGENT">{t('priorities.URGENT')}</option>
                  <option value="PRE_SURGERY">{t('priorities.PRE_SURGERY')}</option>
                </select>
              </label>

              <div>
                <span className="text-xs text-slate-400 mb-1 block">{t('testsLabel')}</span>
                <div className="flex flex-wrap gap-1.5 mb-2">
                  {QUICK_TESTS.map((qt) => (
                    <button
                      key={qt}
                      type="button"
                      onClick={() =>
                        setTestsInput((prev) =>
                          prev.includes(qt) ? prev : prev.trim() ? `${prev.trim()}, ${qt}` : qt,
                        )
                      }
                      className="px-2 py-1 rounded-lg bg-white/5 border border-white/10 text-slate-300 text-xs hover:bg-cyan-500/20 hover:border-cyan-500/30"
                    >
                      + {qt}
                    </button>
                  ))}
                </div>
                <textarea
                  rows={3}
                  value={testsInput}
                  onChange={(e) => setTestsInput(e.target.value)}
                  placeholder={t('testsPlaceholder')}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-white/5 border border-white/15 text-white text-sm"
                />
              </div>

              <label className="block">
                <span className="text-xs text-slate-400 mb-1 block">{t('clinicalNotesLabel')}</span>
                <textarea
                  rows={2}
                  value={clinicalNotes}
                  onChange={(e) => setClinicalNotes(e.target.value)}
                  placeholder={t('clinicalNotesPlaceholder')}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-white/5 border border-white/15 text-white text-sm"
                />
              </label>

              <div className="flex gap-2 justify-end pt-2">
                <button
                  type="button"
                  onClick={() => setShowNew(false)}
                  className="px-4 py-2 rounded-xl bg-white/5 text-slate-300 text-sm"
                >
                  {t('cancel')}
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleCreateOrder()}
                  className="px-5 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-white text-sm font-medium"
                >
                  {submitting ? t('saving') : t('submitOrder')}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </DashboardShell>
  )
}
