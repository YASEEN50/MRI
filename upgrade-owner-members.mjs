#!/usr/bin/env node
/**
 * upgrade-owner-members.mjs
 *
 * Accurate Owner member/doctor/patient/facility counts & full /owner/users directory:
 * 1. Fixes GET /api/admin/stats (count true CLIENT users, exclude OWNER preview Doctor/Facility profiles, add totalAdmins & suspendedUsers).
 * 2. Excludes OWNER preview profiles from GET /api/admin/doctors & GET /api/admin/facilities.
 * 3. Adds GET /api/owner/users (paginated directory with role/status/approval filters, search, live role counts).
 * 4. Adds /owner/users page (Members, Patients, Doctors, Facilities & Admins directory with inline Suspend / Unsuspend / Revoke Verification).
 * 5. Updates /owner/page.tsx stat card links (/owner/users, /admin/doctors, /admin/facilities) + Quick Action card.
 * 6. Updates Navbar.tsx, breadcrumbs.ts, and all 8 locale message files (ar, en, fr, es, de, tr, ru, zh).
 */

import fs from 'node:fs'
import path from 'node:path'

const ROOT = process.env.MRI_TARGET_DIR
  ? path.resolve(process.env.MRI_TARGET_DIR)
  : process.cwd()

const stats = {
  created: 0,
  updated: 0,
  skipped: 0,
  warnings: [],
}

function resolveFile(relPath) {
  return path.join(ROOT, relPath)
}

function readNormalized(relPath) {
  const full = resolveFile(relPath)
  if (!fs.existsSync(full)) return null
  const raw = fs.readFileSync(full, 'utf8')
  const eol = raw.includes('\r\n') ? '\r\n' : '\n'
  return { full, raw, norm: raw.replace(/\r\n/g, '\n'), eol }
}

function writeNormalized(full, normContent, eol) {
  fs.mkdirSync(path.dirname(full), { recursive: true })
  const out = eol === '\r\n' ? normContent.replace(/\n/g, '\r\n') : normContent
  fs.writeFileSync(full, out, 'utf8')
}

function writeIfChanged(relPath, content) {
  const existing = readNormalized(relPath)
  const norm = content.replace(/\r\n/g, '\n')
  if (!existing) {
    writeNormalized(resolveFile(relPath), norm, '\n')
    stats.created++
    return
  }
  if (existing.norm === norm) {
    stats.skipped++
    return
  }
  writeNormalized(existing.full, norm, existing.eol)
  stats.updated++
}

function replaceExact(relPath, alreadyApplied, target, replacement) {
  const file = readNormalized(relPath)
  if (!file) {
    stats.warnings.push(`Missing file: ${relPath}`)
    return
  }
  if (alreadyApplied(file.norm)) {
    stats.skipped++
    return
  }
  const tNorm = target.replace(/\r\n/g, '\n')
  const rNorm = replacement.replace(/\r\n/g, '\n')
  if (!file.norm.includes(tNorm)) {
    stats.warnings.push(`Target block not found in ${relPath}`)
    return
  }
  const updated = file.norm.replace(tNorm, rNorm)
  if (updated === file.norm) {
    stats.skipped++
    return
  }
  writeNormalized(file.full, updated, file.eol)
  stats.updated++
}

function mergeLocaleJson(relPath, mutateFn) {
  const file = readNormalized(relPath)
  if (!file) {
    stats.warnings.push(`Missing locale file: ${relPath}`)
    return
  }
  let data
  try {
    data = JSON.parse(file.norm)
  } catch (err) {
    stats.warnings.push(`Invalid JSON in ${relPath}: ${err.message}`)
    return
  }
  const before = JSON.stringify(data, null, 2) + '\n'
  mutateFn(data)
  const after = JSON.stringify(data, null, 2) + '\n'
  if (before === after) {
    stats.skipped++
    return
  }
  writeNormalized(file.full, after, file.eol)
  stats.updated++
}

// ============================================================================
// 1. API: /api/admin/stats — Accurate Client / Doctor / Facility / Admin counts
// ============================================================================
writeIfChanged(
  'src/app/api/admin/stats/route.ts',
`// src/app/api/admin/stats/route.ts
import { NextRequest } from 'next/server'
import { Role } from '@prisma/client'
import { requirePrivilegedAuth } from '@/infrastructure/auth/providers/role-guard'
import { hasAdminPermission, ADMIN_PERMISSION_KEYS } from '@/lib/admin/permissions'
import { ok, fromAppError, serverError } from '@/lib/api-response'
import { prisma, db } from '@/lib/prisma'

export async function GET(_req: NextRequest) {
  try {
    const auth = await requirePrivilegedAuth()
    if (!auth.success) return fromAppError(auth.error)

    const canViewRevenue = await hasAdminPermission(
      auth.context.userId,
      auth.context.role,
      ADMIN_PERMISSION_KEYS.canViewAnalytics,
    )

    const nonPreviewUserWhere = {
      role: { not: Role.OWNER },
      deletedAt: null,
    }

    const [
      totalUsers,
      totalClients,
      totalAdmins,
      suspendedUsers,
      totalDoctors,
      totalFacilities,
      pendingDoctors,
      pendingFacilities,
      pendingPublications,
      pendingAds,
      pendingReports,
      openTickets,
      pendingWithdrawals,
      pendingRefunds,
      suspiciousDocs,
      myOpenTasks,
      totalAppointments,
      completedAppointments,
      totalReviews,
      platformRevenue,
    ] = await Promise.all([
      prisma.user.count({ where: { deletedAt: null } }),
      prisma.user.count({ where: { role: Role.CLIENT, deletedAt: null } }),
      prisma.user.count({ where: { role: Role.ADMIN, deletedAt: null } }),
      prisma.user.count({ where: { deletedAt: null, isActive: false, role: { not: Role.OWNER } } }),
      prisma.doctorProfile.count({
        where: { deletedAt: null, user: nonPreviewUserWhere },
      }),
      prisma.facilityProfile.count({
        where: { deletedAt: null, user: nonPreviewUserWhere },
      }),
      prisma.doctorProfile.count({
        where: {
          approvalStatus: { in: ['PENDING', 'DOCUMENTS_REVIEW'] },
          deletedAt: null,
          user: nonPreviewUserWhere,
        },
      }),
      prisma.facilityProfile.count({
        where: {
          approvalStatus: { in: ['PENDING', 'DOCUMENTS_REVIEW'] },
          deletedAt: null,
          user: nonPreviewUserWhere,
        },
      }),
      prisma.publication.count({
        where: { status: 'PENDING_REVIEW', deletedAt: null },
      }),
      prisma.paidAdvertisement.count({
        where: { status: 'PENDING_REVIEW' },
      }),
      prisma.contentReport.count({
        where: { status: 'PENDING' },
      }),
      prisma.supportTicket.count({
        where: { status: { in: ['OPEN', 'WAITING_SUPPORT'] } },
      }),
      prisma.withdrawalRequest.count({
        where: { status: { in: ['PENDING', 'PROCESSING'] } },
      }),
      prisma.transaction.count({
        where: { type: 'REFUND', status: 'PENDING' },
      }),
      prisma.verificationDocument.count({
        where: { forensicsScore: { gte: 40 } },
      }),
      db.adminTask.count({
        where: {
          assignedTo: auth.context.userId,
          status: { in: ['OPEN', 'IN_PROGRESS'] },
        },
      }),
      prisma.appointment.count({ where: { deletedAt: null } }),
      prisma.appointment.count({ where: { status: 'COMPLETED', deletedAt: null } }),
      prisma.review.count({ where: { deletedAt: null } }),
      canViewRevenue
        ? prisma.transaction.aggregate({
            where: { status: 'COMPLETED' },
            _sum: { platformFee: true },
          })
        : Promise.resolve(null),
    ])

    return ok({
      totalUsers,
      totalDoctors,
      totalClients,
      totalFacilities,
      totalAdmins,
      suspendedUsers,
      pendingDoctors,
      pendingFacilities,
      pendingPublications,
      pendingAds,
      pendingReports,
      openTickets,
      pendingWithdrawals,
      pendingRefunds,
      suspiciousDocs,
      myOpenTasks,
      totalAppointments,
      completedAppointments,
      totalReviews,
      platformRevenue:
        platformRevenue != null ? Number(platformRevenue._sum.platformFee ?? 0) : null,
    })
  } catch (err) {
    console.error('[GET /api/admin/stats]', err)
    return serverError()
  }
}
`,
)

// ============================================================================
// 2. API: Exclude OWNER preview profiles from /api/admin/doctors & /api/admin/facilities
// ============================================================================
replaceExact(
  'src/app/api/admin/doctors/route.ts',
  (s) => s.includes('role: { not: Role.OWNER }'),
  `import { ApprovalStatus, Prisma } from '@prisma/client'`,
  `import { ApprovalStatus, Prisma, Role } from '@prisma/client'`,
)

replaceExact(
  'src/app/api/admin/doctors/route.ts',
  (s) => s.includes('role: { not: Role.OWNER }'),
  `    const where: Prisma.DoctorProfileWhereInput = { deletedAt: null }`,
  `    const where: Prisma.DoctorProfileWhereInput = {
      deletedAt: null,
      user: { role: { not: Role.OWNER }, deletedAt: null },
    }`,
)

replaceExact(
  'src/app/api/admin/facilities/route.ts',
  (s) => s.includes('role: { not: Role.OWNER }'),
  `import { ApprovalStatus, FacilityType, Prisma } from '@prisma/client'`,
  `import { ApprovalStatus, FacilityType, Prisma, Role } from '@prisma/client'`,
)

replaceExact(
  'src/app/api/admin/facilities/route.ts',
  (s) => s.includes('role: { not: Role.OWNER }'),
  `    const where: Prisma.FacilityProfileWhereInput = { deletedAt: null }`,
  `    const where: Prisma.FacilityProfileWhereInput = {
      deletedAt: null,
      user: { role: { not: Role.OWNER }, deletedAt: null },
    }`,
)

// ============================================================================
// 3. API: GET /api/owner/users — Paginated Members, Patients, Doctors, Facilities & Admins
// ============================================================================
writeIfChanged(
  'src/app/api/owner/users/route.ts',
`import { NextRequest } from 'next/server'
import { ApprovalStatus, Prisma, Role } from '@prisma/client'
import { requireOwnerAuth } from '@/infrastructure/auth/providers/role-guard'
import { ok, fromAppError, serverError } from '@/lib/api-response'
import { prisma } from '@/lib/prisma'

const ALLOWED_ROLES = new Set<string>([
  Role.CLIENT,
  Role.DOCTOR,
  Role.FACILITY,
  Role.ADMIN,
])

const ALLOWED_APPROVAL = new Set<string>([
  ApprovalStatus.PENDING,
  ApprovalStatus.DOCUMENTS_REVIEW,
  ApprovalStatus.APPROVED,
  ApprovalStatus.REJECTED,
])

export async function GET(req: NextRequest) {
  try {
    const auth = await requireOwnerAuth()
    if (!auth.success) return fromAppError(auth.error)

    const roleParam = (req.nextUrl.searchParams.get('role') ?? 'ALL').toUpperCase()
    const statusParam = (req.nextUrl.searchParams.get('status') ?? 'ALL').toUpperCase()
    const approvalParam = (req.nextUrl.searchParams.get('approval') ?? 'ALL').toUpperCase()
    const search = req.nextUrl.searchParams.get('search')?.trim() ?? ''
    const page = Math.max(1, Number(req.nextUrl.searchParams.get('page') ?? 1) || 1)
    const limit = Math.min(100, Math.max(1, Number(req.nextUrl.searchParams.get('limit') ?? 25) || 25))
    const skip = (page - 1) * limit

    const baseWhere: Prisma.UserWhereInput = {
      deletedAt: null,
      role: { not: Role.OWNER },
    }

    const andFilters: Prisma.UserWhereInput[] = []

    if (roleParam !== 'ALL' && ALLOWED_ROLES.has(roleParam)) {
      andFilters.push({ role: roleParam as Role })
    }

    if (statusParam === 'ACTIVE') {
      andFilters.push({ isActive: true })
    } else if (statusParam === 'SUSPENDED') {
      andFilters.push({ isActive: false })
    }

    if (approvalParam !== 'ALL' && ALLOWED_APPROVAL.has(approvalParam)) {
      const targetApproval = approvalParam as ApprovalStatus
      andFilters.push({
        OR: [
          { doctorProfile: { is: { approvalStatus: targetApproval, deletedAt: null } } },
          { facilityProfile: { is: { approvalStatus: targetApproval, deletedAt: null } } },
        ],
      })
    }

    if (search) {
      andFilters.push({
        OR: [
          { email: { contains: search, mode: 'insensitive' } },
          { piUsername: { contains: search, mode: 'insensitive' } },
          { phone: { contains: search } },
          { clientProfile: { is: { firstName: { contains: search, mode: 'insensitive' } } } },
          { clientProfile: { is: { lastName: { contains: search, mode: 'insensitive' } } } },
          { doctorProfile: { is: { firstName: { contains: search, mode: 'insensitive' } } } },
          { doctorProfile: { is: { lastName: { contains: search, mode: 'insensitive' } } } },
          { doctorProfile: { is: { specialization: { contains: search, mode: 'insensitive' } } } },
          { doctorProfile: { is: { licenseNumber: { contains: search, mode: 'insensitive' } } } },
          { facilityProfile: { is: { name: { contains: search, mode: 'insensitive' } } } },
          { facilityProfile: { is: { licenseNumber: { contains: search, mode: 'insensitive' } } } },
          { facilityProfile: { is: { city: { contains: search, mode: 'insensitive' } } } },
        ],
      })
    }

    const where: Prisma.UserWhereInput =
      andFilters.length > 0 ? { ...baseWhere, AND: andFilters } : baseWhere

    const [
      users,
      total,
      allMembersCount,
      clientsCount,
      doctorsCount,
      facilitiesCount,
      adminsCount,
      suspendedCount,
    ] = await Promise.all([
      prisma.user.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          email: true,
          piUsername: true,
          phone: true,
          role: true,
          isActive: true,
          createdAt: true,
          clientProfile: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              city: true,
              piCreditBalance: true,
              deletedAt: true,
            },
          },
          doctorProfile: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              specialization: true,
              licenseNumber: true,
              city: true,
              approvalStatus: true,
              deletedAt: true,
            },
          },
          facilityProfile: {
            select: {
              id: true,
              name: true,
              type: true,
              licenseNumber: true,
              city: true,
              approvalStatus: true,
              deletedAt: true,
            },
          },
          _count: {
            select: {
              appointments: true,
              reviews: true,
            },
          },
        },
      }),
      prisma.user.count({ where }),
      prisma.user.count({ where: baseWhere }),
      prisma.user.count({ where: { deletedAt: null, role: Role.CLIENT } }),
      prisma.user.count({ where: { deletedAt: null, role: Role.DOCTOR } }),
      prisma.user.count({ where: { deletedAt: null, role: Role.FACILITY } }),
      prisma.user.count({ where: { deletedAt: null, role: Role.ADMIN } }),
      prisma.user.count({ where: { ...baseWhere, isActive: false } }),
    ])

    const rows = users.map((u) => {
      const doc = u.doctorProfile && !u.doctorProfile.deletedAt ? u.doctorProfile : null
      const fac = u.facilityProfile && !u.facilityProfile.deletedAt ? u.facilityProfile : null
      const cli = u.clientProfile && !u.clientProfile.deletedAt ? u.clientProfile : null

      let displayName = ''
      if (u.role === Role.DOCTOR && doc) {
        displayName = \`\${doc.firstName} \${doc.lastName}\`.trim()
      } else if (u.role === Role.FACILITY && fac) {
        displayName = fac.name
      } else if (cli) {
        displayName = \`\${cli.firstName} \${cli.lastName}\`.trim()
      } else if (doc) {
        displayName = \`\${doc.firstName} \${doc.lastName}\`.trim()
      } else if (fac) {
        displayName = fac.name
      } else if (u.piUsername) {
        displayName = \`@\${u.piUsername}\`
      } else if (u.email) {
        displayName = u.email
      } else {
        displayName = u.id.slice(0, 8)
      }

      const approvalStatus =
        u.role === Role.DOCTOR
          ? doc?.approvalStatus ?? null
          : u.role === Role.FACILITY
            ? fac?.approvalStatus ?? null
            : null

      return {
        id: u.id,
        displayName,
        email: u.email,
        piUsername: u.piUsername,
        phone: u.phone,
        role: u.role,
        isActive: u.isActive,
        approvalStatus,
        profileId: u.role === Role.DOCTOR ? doc?.id ?? null : u.role === Role.FACILITY ? fac?.id ?? null : cli?.id ?? null,
        city: doc?.city ?? fac?.city ?? cli?.city ?? null,
        specialization: doc?.specialization ?? null,
        facilityType: fac?.type ?? null,
        licenseNumber: doc?.licenseNumber ?? fac?.licenseNumber ?? null,
        appointmentsCount: u._count.appointments,
        reviewsCount: u._count.reviews,
        piCreditBalance: cli ? Number(cli.piCreditBalance ?? 0) : 0,
        createdAt: u.createdAt.toISOString(),
      }
    })

    return ok(rows, {
      total,
      page,
      limit,
      counts: {
        all: allMembersCount,
        clients: clientsCount,
        doctors: doctorsCount,
        facilities: facilitiesCount,
        admins: adminsCount,
        suspended: suspendedCount,
      },
    })
  } catch (err) {
    console.error('[GET /api/owner/users]', err)
    return serverError()
  }
}
`,
)

// ============================================================================
// 4. PAGE: /owner/users — Members & Patients Directory UI
// ============================================================================
writeIfChanged(
  'src/app/owner/users/page.tsx',
`'use client'
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Role } from '@prisma/client'
import OwnerSubpageLayout from '@/components/owner/OwnerSubpageLayout'
import { useRequireAuth } from '@/hooks/useRequireAuth'
import { useAppLocale } from '@/hooks/useAppLocale'

interface MemberRow {
  id: string
  displayName: string
  email: string | null
  piUsername: string | null
  phone: string | null
  role: 'CLIENT' | 'DOCTOR' | 'FACILITY' | 'ADMIN'
  isActive: boolean
  approvalStatus: string | null
  profileId: string | null
  city: string | null
  specialization: string | null
  facilityType: string | null
  licenseNumber: string | null
  appointmentsCount: number
  reviewsCount: number
  piCreditBalance: number
  createdAt: string
}

interface RoleCounts {
  all: number
  clients: number
  doctors: number
  facilities: number
  admins: number
  suspended: number
}

type RoleFilter = 'ALL' | 'CLIENT' | 'DOCTOR' | 'FACILITY' | 'ADMIN' | 'SUSPENDED'

const ROLE_BADGE: Record<MemberRow['role'], string> = {
  CLIENT: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30',
  DOCTOR: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  FACILITY: 'bg-blue-500/15 text-blue-300 border-blue-500/30',
  ADMIN: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
}

const APPROVAL_BADGE: Record<string, string> = {
  APPROVED: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  PENDING: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  DOCUMENTS_REVIEW: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
  REJECTED: 'bg-red-500/15 text-red-300 border-red-500/30',
}

export default function OwnerUsersDirectoryPage() {
  const { isLoading, isAuthenticated } = useRequireAuth({ roles: [Role.OWNER] })
  const { dateLocale } = useAppLocale()
  const t = useTranslations('owner.usersDir')

  const [roleFilter, setRoleFilter] = useState<RoleFilter>('ALL')
  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [users, setUsers] = useState<MemberRow[]>([])
  const [total, setTotal] = useState(0)
  const [counts, setCounts] = useState<RoleCounts>({
    all: 0,
    clients: 0,
    doctors: 0,
    facilities: 0,
    admins: 0,
    suspended: 0,
  })
  const [fetching, setFetching] = useState(true)
  const [msg, setMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null)

  const [actionTarget, setActionTarget] = useState<{
    user: MemberRow
    type: 'suspend' | 'unsuspend' | 'revoke-verification'
  } | null>(null)
  const [reason, setReason] = useState('')
  const [acting, setActing] = useState(false)

  const limit = 25

  const load = useCallback(async () => {
    setFetching(true)
    try {
      const params = new URLSearchParams({
        page: String(page),
        limit: String(limit),
      })
      if (roleFilter === 'SUSPENDED') {
        params.set('status', 'SUSPENDED')
      } else if (roleFilter !== 'ALL') {
        params.set('role', roleFilter)
      }
      if (search.trim()) {
        params.set('search', search.trim())
      }
      const res = await fetch(\`/api/owner/users?\${params.toString()}\`, { cache: 'no-store' })
      const json = await res.json().catch(() => null)
      if (json?.success) {
        setUsers(Array.isArray(json.data) ? json.data : [])
        setTotal(Number(json.meta?.total ?? 0))
        if (json.meta?.counts) {
          setCounts(json.meta.counts)
        }
      }
    } catch {
      setMsg({ type: 'error', text: t('load_error') })
    } finally {
      setFetching(false)
    }
  }, [page, roleFilter, search, t])

  useEffect(() => {
    if (isLoading || !isAuthenticated) return
    void load()
  }, [isLoading, isAuthenticated, load])

  function switchTab(next: RoleFilter) {
    setRoleFilter(next)
    setPage(1)
  }

  function submitSearch(e: React.FormEvent) {
    e.preventDefault()
    setSearch(searchInput.trim())
    setPage(1)
  }

  function clearSearch() {
    setSearchInput('')
    setSearch('')
    setPage(1)
  }

  async function confirmAction() {
    if (!actionTarget) return
    const needsReason =
      actionTarget.type === 'suspend' || actionTarget.type === 'revoke-verification'
    if (needsReason && reason.trim().length < 3) {
      setMsg({ type: 'error', text: t('reason_required') })
      return
    }
    setActing(true)
    setMsg(null)
    try {
      const res = await fetch(
        \`/api/owner/users/\${actionTarget.user.id}/\${actionTarget.type}\`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(needsReason ? { reason: reason.trim() } : {}),
        },
      )
      const json = await res.json().catch(() => null)
      if (!res.ok || json?.data?.error || json?.success === false) {
        setMsg({
          type: 'error',
          text: json?.data?.message ?? json?.error?.message ?? t('action_error'),
        })
        return
      }
      setMsg({
        type: 'success',
        text: json?.data?.message ?? t('action_done'),
      })
      setActionTarget(null)
      setReason('')
      await load()
    } catch {
      setMsg({ type: 'error', text: t('action_error') })
    } finally {
      setActing(false)
    }
  }

  const totalPages = Math.max(1, Math.ceil(total / limit))

  const tabs: Array<{ key: RoleFilter; label: string; count: number; icon: string }> = [
    { key: 'ALL', label: t('tab_all'), count: counts.all, icon: '👥' },
    { key: 'CLIENT', label: t('tab_clients'), count: counts.clients, icon: '🧑‍⚕️' },
    { key: 'DOCTOR', label: t('tab_doctors'), count: counts.doctors, icon: '👨‍⚕️' },
    { key: 'FACILITY', label: t('tab_facilities'), count: counts.facilities, icon: '🏥' },
    { key: 'ADMIN', label: t('tab_admins'), count: counts.admins, icon: '🛡️' },
    { key: 'SUSPENDED', label: t('tab_suspended'), count: counts.suspended, icon: '⛔' },
  ]

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="animate-spin w-10 h-10 border-2 border-primary border-t-transparent rounded-full" />
      </div>
    )
  }

  return (
    <OwnerSubpageLayout
      title={t('title')}
      subtitle={t('subtitle')}
      maxWidth="7xl"
    >
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 mb-6">
        {tabs.map((tab) => {
          const active = roleFilter === tab.key
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => switchTab(tab.key)}
              className={\`p-3.5 rounded-xl border text-start transition-all \${
                active
                  ? 'bg-primary/20 border-primary/50 text-white'
                  : 'bg-white/[0.03] border-white/[0.08] text-slate-300 hover:bg-white/[0.06]'
              }\`}
            >
              <div className="flex items-center justify-between gap-2 mb-1">
                <span className="text-lg">{tab.icon}</span>
                <span className="text-lg font-bold text-white">
                  {tab.count.toLocaleString(dateLocale)}
                </span>
              </div>
              <p className="text-xs font-medium truncate">{tab.label}</p>
            </button>
          )
        })}
      </div>

      <form onSubmit={submitSearch} className="flex flex-wrap items-center gap-2.5 mb-5">
        <input
          type="text"
          value={searchInput}
          onChange={(e) => setSearchInput(e.target.value)}
          placeholder={t('search_placeholder')}
          className="flex-1 min-w-[240px] bg-white/5 border border-white/15 rounded-xl px-4 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-primary"
        />
        <button
          type="submit"
          className="px-4 py-2.5 rounded-xl text-sm font-medium bg-primary hover:bg-primary/90 text-white transition-all"
        >
          {t('search_btn')}
        </button>
        {search && (
          <button
            type="button"
            onClick={clearSearch}
            className="px-3.5 py-2.5 rounded-xl text-sm bg-white/5 hover:bg-white/10 text-slate-300 border border-white/10"
          >
            {t('clear_btn')}
          </button>
        )}
        <span className="text-xs text-slate-400 ms-auto">
          {t('matching_count', { count: total.toLocaleString(dateLocale) })}
        </span>
      </form>

      {msg && (
        <div
          className={\`mb-4 px-4 py-3 rounded-xl text-sm border \${
            msg.type === 'success'
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
              : 'bg-red-500/10 border-red-500/30 text-red-300'
          }\`}
        >
          {msg.text}
        </div>
      )}

      {actionTarget && (
        <div className="mb-5 p-4 rounded-2xl bg-slate-900/90 border border-amber-500/40 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-semibold text-white">
              {actionTarget.type === 'suspend'
                ? t('confirm_suspend_title', { name: actionTarget.user.displayName })
                : actionTarget.type === 'unsuspend'
                  ? t('confirm_unsuspend_title', { name: actionTarget.user.displayName })
                  : t('confirm_revoke_title', { name: actionTarget.user.displayName })}
            </p>
            <button
              type="button"
              onClick={() => { setActionTarget(null); setReason('') }}
              className="text-xs text-slate-400 hover:text-white"
            >
              {t('cancel_btn')}
            </button>
          </div>
          {(actionTarget.type === 'suspend' || actionTarget.type === 'revoke-verification') && (
            <input
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={t('reason_placeholder')}
              className="w-full bg-white/5 border border-white/15 rounded-xl px-3.5 py-2 text-sm text-white placeholder:text-slate-500"
            />
          )}
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={acting}
              onClick={() => void confirmAction()}
              className="px-4 py-2 rounded-xl text-xs font-semibold bg-red-600 hover:bg-red-500 text-white disabled:opacity-50"
            >
              {acting ? '...' : t('confirm_btn')}
            </button>
            <button
              type="button"
              disabled={acting}
              onClick={() => { setActionTarget(null); setReason('') }}
              className="px-4 py-2 rounded-xl text-xs bg-white/5 hover:bg-white/10 text-slate-300"
            >
              {t('cancel_btn')}
            </button>
          </div>
        </div>
      )}

      {fetching ? (
        <div className="py-16 flex justify-center">
          <div className="animate-spin w-8 h-8 border-2 border-primary border-t-transparent rounded-full" />
        </div>
      ) : users.length === 0 ? (
        <div className="py-16 text-center rounded-2xl bg-white/[0.02] border border-white/[0.08] text-slate-400 text-sm">
          {t('empty')}
        </div>
      ) : (
        <div className="space-y-3">
          {users.map((u) => (
            <div
              key={u.id}
              className="rounded-2xl p-4 bg-white/[0.03] border border-white/[0.08] flex flex-col lg:flex-row lg:items-center justify-between gap-4"
            >
              <div className="space-y-1.5 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-white font-semibold text-sm truncate">
                    {u.displayName}
                  </span>
                  <span className={\`px-2 py-0.5 rounded-lg text-[11px] font-medium border \${ROLE_BADGE[u.role]}\`}>
                    {t(\`role_\${u.role.toLowerCase()}\`)}
                  </span>
                  <span
                    className={\`px-2 py-0.5 rounded-lg text-[11px] font-medium border \${
                      u.isActive
                        ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/25'
                        : 'bg-red-500/15 text-red-300 border-red-500/30'
                    }\`}
                  >
                    {u.isActive ? t('status_active') : t('status_suspended')}
                  </span>
                  {u.approvalStatus && (
                    <span
                      className={\`px-2 py-0.5 rounded-lg text-[11px] font-medium border \${
                        APPROVAL_BADGE[u.approvalStatus] ?? 'bg-white/5 text-slate-300 border-white/10'
                      }\`}
                    >
                      {t(\`approval_\${u.approvalStatus.toLowerCase()}\`)}
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-400">
                  {u.piUsername && <span dir="ltr">@{u.piUsername}</span>}
                  {u.email && <span dir="ltr">{u.email}</span>}
                  {u.phone && <span dir="ltr">{u.phone}</span>}
                  {u.city && <span>📍 {u.city}</span>}
                  {u.specialization && <span>🩺 {u.specialization}</span>}
                  {u.licenseNumber && <span>🪪 {u.licenseNumber}</span>}
                </div>

                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-500">
                  <span>{t('appointments_count', { count: u.appointmentsCount })}</span>
                  <span>{t('reviews_count', { count: u.reviewsCount })}</span>
                  {u.piCreditBalance > 0 && (
                    <span className="text-sky-300" dir="ltr">
                      {t('credit_balance', { amount: u.piCreditBalance.toFixed(4) })}
                    </span>
                  )}
                  <span>
                    {t('joined_at')}: {new Date(u.createdAt).toLocaleDateString(dateLocale)}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {u.role === 'DOCTOR' && u.profileId && (
                  <Link
                    href={\`/admin/doctors/\${u.profileId}/verify\`}
                    className="px-3 py-1.5 rounded-xl text-xs bg-white/5 hover:bg-white/10 text-slate-200 border border-white/10"
                  >
                    {t('inspect_btn')}
                  </Link>
                )}
                {u.role === 'FACILITY' && u.profileId && (
                  <Link
                    href={\`/admin/facilities/\${u.profileId}/verify\`}
                    className="px-3 py-1.5 rounded-xl text-xs bg-white/5 hover:bg-white/10 text-slate-200 border border-white/10"
                  >
                    {t('inspect_btn')}
                  </Link>
                )}
                {u.role === 'ADMIN' && (
                  <Link
                    href={\`/owner/admins/\${u.id}\`}
                    className="px-3 py-1.5 rounded-xl text-xs bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/30"
                  >
                    {t('permissions_btn')}
                  </Link>
                )}
                {u.approvalStatus === 'APPROVED' && (
                  <button
                    type="button"
                    onClick={() => { setActionTarget({ user: u, type: 'revoke-verification' }); setReason('') }}
                    className="px-3 py-1.5 rounded-xl text-xs bg-orange-500/15 hover:bg-orange-500/25 text-orange-300 border border-orange-500/30"
                  >
                    {t('revoke_btn')}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setActionTarget({
                      user: u,
                      type: u.isActive ? 'suspend' : 'unsuspend',
                    })
                    setReason('')
                  }}
                  className={\`px-3 py-1.5 rounded-xl text-xs border \${
                    u.isActive
                      ? 'bg-red-500/15 hover:bg-red-500/25 text-red-300 border-red-500/30'
                      : 'bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border-emerald-500/30'
                  }\`}
                >
                  {u.isActive ? t('suspend_btn') : t('unsuspend_btn')}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {totalPages > 1 && (
        <div className="flex items-center justify-center gap-3 mt-6">
          <button
            type="button"
            disabled={page <= 1 || fetching}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="px-4 py-2 rounded-xl text-xs bg-white/5 hover:bg-white/10 text-slate-200 border border-white/10 disabled:opacity-40"
          >
            {t('prev_page')}
          </button>
          <span className="text-xs text-slate-400">
            {page} / {totalPages}
          </span>
          <button
            type="button"
            disabled={page >= totalPages || fetching}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            className="px-4 py-2 rounded-xl text-xs bg-white/5 hover:bg-white/10 text-slate-200 border border-white/10 disabled:opacity-40"
          >
            {t('next_page')}
          </button>
        </div>
      )}
    </OwnerSubpageLayout>
  )
}
`,
)

// ============================================================================
// 5. PAGE: /owner/page.tsx — Link stat cards cleanly + add /owner/users quick action
// ============================================================================
replaceExact(
  'src/app/owner/page.tsx',
  (s) => s.includes('totalAdmins?: number'),
  `interface Stats {
  totalUsers: number; totalDoctors: number; totalClients: number; totalFacilities: number
  pendingDoctors: number; pendingFacilities: number; pendingPublications: number
  totalAppointments: number; completedAppointments: number; totalReviews: number; platformRevenue?: number
}`,
  `interface Stats {
  totalUsers: number; totalDoctors: number; totalClients: number; totalFacilities: number
  totalAdmins?: number; suspendedUsers?: number
  pendingDoctors: number; pendingFacilities: number; pendingPublications: number
  totalAppointments: number; completedAppointments: number; totalReviews: number; platformRevenue?: number
}`,
)

replaceExact(
  'src/app/owner/page.tsx',
  (s) => s.includes("href: '/admin/doctors'"),
  `  const statCards = [
    { label: to('stat_users'), value: stats?.totalUsers ?? 0, icon: '👥', clr: '#6366f1', sub: \`\${stats?.totalClients ?? 0} \${to('stat_patients')}\`, href: null },
    { label: to('stat_doctors'), value: stats?.totalDoctors ?? 0, icon: '👨‍⚕️', clr: '#10b981', sub: \`\${stats?.pendingDoctors ?? 0} \${to('stat_pending')}\`, href: '/dashboard/admin/pending' },
    { label: to('stat_facilities'), value: stats?.totalFacilities ?? 0, icon: '🏥', clr: '#3b82f6', sub: \`\${stats?.pendingFacilities ?? 0} \${to('stat_pending')}\`, href: '/dashboard/admin/pending' },`,
  `  const statCards = [
    { label: to('stat_users'), value: stats?.totalUsers ?? 0, icon: '👥', clr: '#6366f1', sub: \`\${stats?.totalClients ?? 0} \${to('stat_patients')}\`, href: '/owner/users' },
    { label: to('stat_doctors'), value: stats?.totalDoctors ?? 0, icon: '👨‍⚕️', clr: '#10b981', sub: \`\${stats?.pendingDoctors ?? 0} \${to('stat_pending')}\`, href: '/admin/doctors' },
    { label: to('stat_facilities'), value: stats?.totalFacilities ?? 0, icon: '🏥', clr: '#3b82f6', sub: \`\${stats?.pendingFacilities ?? 0} \${to('stat_pending')}\`, href: '/admin/facilities' },`,
)

replaceExact(
  'src/app/owner/page.tsx',
  (s) => s.includes("href: '/owner/users', icon: '👥'"),
  `    { href: '/owner/assign-admin', icon: '🛡️', label: to('qa_admins'), desc: to('qa_admins_desc'), clr: '#60a5fa' },`,
  `    { href: '/owner/users', icon: '👥', label: to('qa_users'), desc: \`\${stats?.totalUsers ?? 0} · \${stats?.totalClients ?? 0} \${to('stat_patients')}\`, clr: '#6366f1' },
    { href: '/owner/assign-admin', icon: '🛡️', label: to('qa_admins'), desc: to('qa_admins_desc'), clr: '#60a5fa' },`,
)

// ============================================================================
// 6. Navigation & Breadcrumbs
// ============================================================================
replaceExact(
  'src/components/common/Navbar.tsx',
  (s) => s.includes("href: '/owner/users'"),
  `      ...(role === Role.ADMIN ? [{ href: '/admin/tasks', label: t('nav.admin_tasks') }] : []),`,
  `      ...(role === Role.OWNER ? [{ href: '/owner/users', label: t('nav.owner_users') }] : []),
      ...(role === Role.ADMIN ? [{ href: '/admin/tasks', label: t('nav.admin_tasks') }] : []),`,
)

replaceExact(
  'src/lib/navigation/breadcrumbs.ts',
  (s) => s.includes("users: { ar: 'الأعضاء والمرضى', en: 'Members & Patients' }"),
  `  'assign-admin': { ar: 'تعيين مشرف', en: 'Assign admin' },`,
  `  'assign-admin': { ar: 'تعيين مشرف', en: 'Assign admin' },
  users: { ar: 'الأعضاء والمرضى', en: 'Members & Patients' },`,
)

// ============================================================================
// 7. Translations (8 Locales: ar, en, fr, es, de, tr, ru, zh)
// ============================================================================
const LOCALE_UPDATES = {
  ar: {
    nav: {
      owner_users: '👥 الأعضاء',
    },
    owner: {
      qa_users: 'الأعضاء والمرضى',
      qa_users_desc: 'سجل المستخدمين والمرضى الكامل',
      usersDir: {
        title: 'سجل الأعضاء والمرضى',
        subtitle: 'عرض وإدارة جميع المرضى، الأطباء، المنشآت، والمديرين المسجلين في المنصة',
        tab_all: 'كل الأعضاء',
        tab_clients: 'المرضى',
        tab_doctors: 'الأطباء',
        tab_facilities: 'المنشآت',
        tab_admins: 'المديرون',
        tab_suspended: 'المجمّدون',
        search_placeholder: 'بحث بالاسم، البريد، @اسم_باي، الهاتف، رقم الرخصة...',
        search_btn: 'بحث',
        clear_btn: 'مسح',
        matching_count: '{count} عضو مطابق',
        role_client: 'مريض',
        role_doctor: 'طبيب',
        role_facility: 'منشأة',
        role_admin: 'مدير',
        status_active: 'نشط',
        status_suspended: 'مجمّد',
        approval_approved: 'موثّق',
        approval_pending: 'معلّق',
        approval_documents_review: 'مراجعة وثائق',
        approval_rejected: 'مرفوض',
        appointments_count: 'المواعيد: {count}',
        reviews_count: 'التقييمات: {count}',
        credit_balance: 'رصيد استرداد: {amount} π',
        joined_at: 'تاريخ الانضمام',
        inspect_btn: 'عرض الملف',
        permissions_btn: 'الصلاحيات',
        revoke_btn: 'إلغاء التوثيق',
        suspend_btn: 'تجميد',
        unsuspend_btn: 'إلغاء التجميد',
        confirm_suspend_title: 'تأكيد تجميد حساب: {name}',
        confirm_unsuspend_title: 'تأكيد إعادة تفعيل حساب: {name}',
        confirm_revoke_title: 'تأكيد إلغاء توثيق: {name}',
        reason_placeholder: 'اكتب السبب (3 أحرف على الأقل)...',
        reason_required: 'يرجى كتابة السبب (3 أحرف على الأقل)',
        confirm_btn: 'تأكيد التنفيذ',
        cancel_btn: 'إلغاء',
        action_done: '✅ تم تنفيذ الإجراء بنجاح',
        action_error: '❌ تعذّر تنفيذ الإجراء',
        load_error: '❌ تعذّر تحميل قائمة الأعضاء',
        empty: 'لا يوجد أعضاء مطابقون للبحث أو التصفية الحالية',
        prev_page: 'السابق',
        next_page: 'التالي',
      },
    },
  },
  en: {
    nav: {
      owner_users: '👥 Members',
    },
    owner: {
      qa_users: 'Members & Patients',
      qa_users_desc: 'Full user & patient directory',
      usersDir: {
        title: 'Members & Patients Directory',
        subtitle: 'Browse and manage all patients, doctors, facilities, and admins on the platform',
        tab_all: 'All Members',
        tab_clients: 'Patients',
        tab_doctors: 'Doctors',
        tab_facilities: 'Facilities',
        tab_admins: 'Admins',
        tab_suspended: 'Suspended',
        search_placeholder: 'Search name, email, @piUsername, phone, license...',
        search_btn: 'Search',
        clear_btn: 'Clear',
        matching_count: '{count} matching members',
        role_client: 'Patient',
        role_doctor: 'Doctor',
        role_facility: 'Facility',
        role_admin: 'Admin',
        status_active: 'Active',
        status_suspended: 'Suspended',
        approval_approved: 'Verified',
        approval_pending: 'Pending',
        approval_documents_review: 'Docs Review',
        approval_rejected: 'Rejected',
        appointments_count: 'Appointments: {count}',
        reviews_count: 'Reviews: {count}',
        credit_balance: 'Refund credit: {amount} π',
        joined_at: 'Joined',
        inspect_btn: 'View Profile',
        permissions_btn: 'Permissions',
        revoke_btn: 'Revoke Verification',
        suspend_btn: 'Suspend',
        unsuspend_btn: 'Unsuspend',
        confirm_suspend_title: 'Suspend account: {name}',
        confirm_unsuspend_title: 'Restore account: {name}',
        confirm_revoke_title: 'Revoke verification: {name}',
        reason_placeholder: 'Enter reason (min 3 characters)...',
        reason_required: 'Reason is required (min 3 characters)',
        confirm_btn: 'Confirm',
        cancel_btn: 'Cancel',
        action_done: '✅ Action completed successfully',
        action_error: '❌ Could not complete action',
        load_error: '❌ Failed to load members list',
        empty: 'No members match your current filter or search',
        prev_page: 'Previous',
        next_page: 'Next',
      },
    },
  },
  fr: {
    nav: {
      owner_users: '👥 Membres',
    },
    owner: {
      qa_users: 'Membres & Patients',
      qa_users_desc: 'Annuaire complet des comptes',
      usersDir: {
        title: 'Annuaire des membres et patients',
        subtitle: 'Consulter et gérer tous les patients, médecins, établissements et administrateurs',
        tab_all: 'Tous',
        tab_clients: 'Patients',
        tab_doctors: 'Médecins',
        tab_facilities: 'Établissements',
        tab_admins: 'Admins',
        tab_suspended: 'Suspendus',
        search_placeholder: 'Nom, e-mail, @piUsername, téléphone, licence...',
        search_btn: 'Rechercher',
        clear_btn: 'Effacer',
        matching_count: '{count} membres',
        role_client: 'Patient',
        role_doctor: 'Médecin',
        role_facility: 'Établissement',
        role_admin: 'Admin',
        status_active: 'Actif',
        status_suspended: 'Suspendu',
        approval_approved: 'Vérifié',
        approval_pending: 'En attente',
        approval_documents_review: 'Révision docs',
        approval_rejected: 'Rejeté',
        appointments_count: 'Rendez-vous : {count}',
        reviews_count: 'Avis : {count}',
        credit_balance: 'Crédit : {amount} π',
        joined_at: 'Inscrit le',
        inspect_btn: 'Voir le dossier',
        permissions_btn: 'Permissions',
        revoke_btn: 'Révoquer',
        suspend_btn: 'Suspendre',
        unsuspend_btn: 'Réactiver',
        confirm_suspend_title: 'Suspendre le compte : {name}',
        confirm_unsuspend_title: 'Réactiver le compte : {name}',
        confirm_revoke_title: 'Révoquer la vérification : {name}',
        reason_placeholder: 'Motif (min. 3 caractères)...',
        reason_required: 'Veuillez saisir un motif (3 caractères min.)',
        confirm_btn: 'Confirmer',
        cancel_btn: 'Annuler',
        action_done: '✅ Action effectuée',
        action_error: '❌ Échec de l’opération',
        load_error: '❌ Impossible de charger les membres',
        empty: 'Aucun membre trouvé',
        prev_page: 'Précédent',
        next_page: 'Suivant',
      },
    },
  },
  es: {
    nav: {
      owner_users: '👥 Miembros',
    },
    owner: {
      qa_users: 'Miembros y Pacientes',
      qa_users_desc: 'Directorio completo de usuarios',
      usersDir: {
        title: 'Directorio de Miembros y Pacientes',
        subtitle: 'Consulta y gestiona pacientes, médicos, centros y administradores',
        tab_all: 'Todos',
        tab_clients: 'Pacientes',
        tab_doctors: 'Médicos',
        tab_facilities: 'Centros',
        tab_admins: 'Admins',
        tab_suspended: 'Suspendidos',
        search_placeholder: 'Nombre, correo, @piUsername, teléfono, licencia...',
        search_btn: 'Buscar',
        clear_btn: 'Limpiar',
        matching_count: '{count} miembros',
        role_client: 'Paciente',
        role_doctor: 'Médico',
        role_facility: 'Centro',
        role_admin: 'Admin',
        status_active: 'Activo',
        status_suspended: 'Suspendido',
        approval_approved: 'Verificado',
        approval_pending: 'Pendiente',
        approval_documents_review: 'Revisión docs',
        approval_rejected: 'Rechazado',
        appointments_count: 'Citas: {count}',
        reviews_count: 'Reseñas: {count}',
        credit_balance: 'Saldo: {amount} π',
        joined_at: 'Registro',
        inspect_btn: 'Ver perfil',
        permissions_btn: 'Permisos',
        revoke_btn: 'Revocar',
        suspend_btn: 'Suspender',
        unsuspend_btn: 'Reactivar',
        confirm_suspend_title: 'Suspender cuenta: {name}',
        confirm_unsuspend_title: 'Reactivar cuenta: {name}',
        confirm_revoke_title: 'Revocar verificación: {name}',
        reason_placeholder: 'Motivo (mín. 3 caracteres)...',
        reason_required: 'El motivo es obligatorio (mín. 3 caracteres)',
        confirm_btn: 'Confirmar',
        cancel_btn: 'Cancelar',
        action_done: '✅ Acción completada',
        action_error: '❌ No se pudo completar',
        load_error: '❌ Error al cargar miembros',
        empty: 'No se encontraron miembros',
        prev_page: 'Anterior',
        next_page: 'Siguiente',
      },
    },
  },
  de: {
    nav: {
      owner_users: '👥 Mitglieder',
    },
    owner: {
      qa_users: 'Mitglieder & Patienten',
      qa_users_desc: 'Vollständiges Nutzerverzeichnis',
      usersDir: {
        title: 'Mitglieder- & Patientenverzeichnis',
        subtitle: 'Alle Patienten, Ärzte, Einrichtungen und Admins im Überblick',
        tab_all: 'Alle',
        tab_clients: 'Patienten',
        tab_doctors: 'Ärzte',
        tab_facilities: 'Einrichtungen',
        tab_admins: 'Admins',
        tab_suspended: 'Gesperrt',
        search_placeholder: 'Name, E-Mail, @piUsername, Telefon, Lizenz...',
        search_btn: 'Suchen',
        clear_btn: 'Zurücksetzen',
        matching_count: '{count} Mitglieder',
        role_client: 'Patient',
        role_doctor: 'Arzt',
        role_facility: 'Einrichtung',
        role_admin: 'Admin',
        status_active: 'Aktiv',
        status_suspended: 'Gesperrt',
        approval_approved: 'Verifiziert',
        approval_pending: 'Ausstehend',
        approval_documents_review: 'Dokumentprüfung',
        approval_rejected: 'Abgelehnt',
        appointments_count: 'Termine: {count}',
        reviews_count: 'Bewertungen: {count}',
        credit_balance: 'Guthaben: {amount} π',
        joined_at: 'Beigetreten',
        inspect_btn: 'Profil ansehen',
        permissions_btn: 'Rechte',
        revoke_btn: 'Widerrufen',
        suspend_btn: 'Sperren',
        unsuspend_btn: 'Entsperren',
        confirm_suspend_title: 'Konto sperren: {name}',
        confirm_unsuspend_title: 'Konto entsperren: {name}',
        confirm_revoke_title: 'Verifizierung widerrufen: {name}',
        reason_placeholder: 'Grund angeben (mind. 3 Zeichen)...',
        reason_required: 'Grund erforderlich (mind. 3 Zeichen)',
        confirm_btn: 'Bestätigen',
        cancel_btn: 'Abbrechen',
        action_done: '✅ Aktion ausgeführt',
        action_error: '❌ Aktion fehlgeschlagen',
        load_error: '❌ Mitglieder konnten nicht geladen werden',
        empty: 'Keine passenden Mitglieder gefunden',
        prev_page: 'Zurück',
        next_page: 'Weiter',
      },
    },
  },
  tr: {
    nav: {
      owner_users: '👥 Üyeler',
    },
    owner: {
      qa_users: 'Üyeler ve Hastalar',
      qa_users_desc: 'Tüm kullanıcı ve hasta dizini',
      usersDir: {
        title: 'Üye ve Hasta Dizini',
        subtitle: 'Tüm hastaları, doktorları, kurumları ve yöneticileri görüntüleyin ve yönetin',
        tab_all: 'Tümü',
        tab_clients: 'Hastalar',
        tab_doctors: 'Doktorlar',
        tab_facilities: 'Kurumlar',
        tab_admins: 'Yöneticiler',
        tab_suspended: 'Askıda',
        search_placeholder: 'Ad, e-posta, @piUsername, telefon, lisans...',
        search_btn: 'Ara',
        clear_btn: 'Temizle',
        matching_count: '{count} üye',
        role_client: 'Hasta',
        role_doctor: 'Doktor',
        role_facility: 'Kurum',
        role_admin: 'Yönetici',
        status_active: 'Aktif',
        status_suspended: 'Askıda',
        approval_approved: 'Onaylı',
        approval_pending: 'Beklemede',
        approval_documents_review: 'Belge İnceleme',
        approval_rejected: 'Reddedildi',
        appointments_count: 'Randevular: {count}',
        reviews_count: 'Değerlendirmeler: {count}',
        credit_balance: 'Bakiye: {amount} π',
        joined_at: 'Katılım',
        inspect_btn: 'Profili Gör',
        permissions_btn: 'Yetkiler',
        revoke_btn: 'Onayı Kaldır',
        suspend_btn: 'Askıya Al',
        unsuspend_btn: 'Aktifleştir',
        confirm_suspend_title: 'Hesabı askıya al: {name}',
        confirm_unsuspend_title: 'Hesabı aktifleştir: {name}',
        confirm_revoke_title: 'Doğrulamayı kaldır: {name}',
        reason_placeholder: 'Neden yazın (en az 3 karakter)...',
        reason_required: 'Neden gerekli (en az 3 karakter)',
        confirm_btn: 'Onayla',
        cancel_btn: 'İptal',
        action_done: '✅ İşlem tamamlandı',
        action_error: '❌ İşlem başarısız',
        load_error: '❌ Üye listesi yüklenemedi',
        empty: 'Eşleşen üye bulunamadı',
        prev_page: 'Önceki',
        next_page: 'Sonraki',
      },
    },
  },
  ru: {
    nav: {
      owner_users: '👥 Участники',
    },
    owner: {
      qa_users: 'Участники и пациенты',
      qa_users_desc: 'Полный реестр пользователей',
      usersDir: {
        title: 'Реестр участников и пациентов',
        subtitle: 'Просмотр и управление пациентами, врачами, клиниками и администраторами',
        tab_all: 'Все',
        tab_clients: 'Пациенты',
        tab_doctors: 'Врачи',
        tab_facilities: 'Клиники',
        tab_admins: 'Админы',
        tab_suspended: 'Заблокированные',
        search_placeholder: 'Имя, email, @piUsername, телефон, лицензия...',
        search_btn: 'Поиск',
        clear_btn: 'Сброс',
        matching_count: 'Найдено: {count}',
        role_client: 'Пациент',
        role_doctor: 'Врач',
        role_facility: 'Клиника',
        role_admin: 'Админ',
        status_active: 'Активен',
        status_suspended: 'Заблокирован',
        approval_approved: 'Проверен',
        approval_pending: 'Ожидает',
        approval_documents_review: 'Проверка док.',
        approval_rejected: 'Отклонён',
        appointments_count: 'Записи: {count}',
        reviews_count: 'Отзывы: {count}',
        credit_balance: 'Баланс возврата: {amount} π',
        joined_at: 'Дата регистрации',
        inspect_btn: 'Профиль',
        permissions_btn: 'Права',
        revoke_btn: 'Снять проверку',
        suspend_btn: 'Заблокировать',
        unsuspend_btn: 'Разблокировать',
        confirm_suspend_title: 'Заблокировать аккаунт: {name}',
        confirm_unsuspend_title: 'Разблокировать аккаунт: {name}',
        confirm_revoke_title: 'Отозвать проверку: {name}',
        reason_placeholder: 'Укажите причину (мин. 3 символа)...',
        reason_required: 'Необходимо указать причину (мин. 3 символа)',
        confirm_btn: 'Подтвердить',
        cancel_btn: 'Отмена',
        action_done: '✅ Операция выполнена',
        action_error: '❌ Ошибка операции',
        load_error: '❌ Не удалось загрузить список',
        empty: 'Участники не найдены',
        prev_page: 'Назад',
        next_page: 'Далее',
      },
    },
  },
  zh: {
    nav: {
      owner_users: '👥 成员名录',
    },
    owner: {
      qa_users: '成员与患者',
      qa_users_desc: '完整用户与患者名录',
      usersDir: {
        title: '成员与患者名录',
        subtitle: '查看并管理平台上的所有患者、医生、医疗机构和管理员',
        tab_all: '全部成员',
        tab_clients: '患者',
        tab_doctors: '医生',
        tab_facilities: '机构',
        tab_admins: '管理员',
        tab_suspended: '已冻结',
        search_placeholder: '搜索姓名、邮箱、@piUsername、电话、执照号...',
        search_btn: '搜索',
        clear_btn: '清除',
        matching_count: '共 {count} 位成员',
        role_client: '患者',
        role_doctor: '医生',
        role_facility: '机构',
        role_admin: '管理员',
        status_active: '正常',
        status_suspended: '已冻结',
        approval_approved: '已认证',
        approval_pending: '待审核',
        approval_documents_review: '证件审核中',
        approval_rejected: '已拒绝',
        appointments_count: '预约：{count}',
        reviews_count: '评价：{count}',
        credit_balance: '退款余额：{amount} π',
        joined_at: '注册时间',
        inspect_btn: '查看资料',
        permissions_btn: '权限管理',
        revoke_btn: '撤销认证',
        suspend_btn: '冻结',
        unsuspend_btn: '解冻',
        confirm_suspend_title: '确认冻结账号：{name}',
        confirm_unsuspend_title: '确认恢复账号：{name}',
        confirm_revoke_title: '确认撤销认证：{name}',
        reason_placeholder: '请输入原因（至少 3 个字符）...',
        reason_required: '请填写原因（至少 3 个字符）',
        confirm_btn: '确认执行',
        cancel_btn: '取消',
        action_done: '✅ 操作已成功完成',
        action_error: '❌ 操作失败',
        load_error: '❌ 无法加载成员列表',
        empty: '未找到匹配的成员',
        prev_page: '上一页',
        next_page: '下一页',
      },
    },
  },
}

for (const [loc, patch] of Object.entries(LOCALE_UPDATES)) {
  mergeLocaleJson(`src/messages/${loc}.json`, (data) => {
    data.nav = { ...(data.nav ?? {}), ...patch.nav }
    data.owner = {
      ...(data.owner ?? {}),
      qa_users: patch.owner.qa_users,
      qa_users_desc: patch.owner.qa_users_desc,
      usersDir: {
        ...(data.owner?.usersDir ?? {}),
        ...patch.owner.usersDir,
      },
    }
  })
}

console.log(JSON.stringify(stats))
if (stats.warnings.length > 0) {
  process.exitCode = 1
}
