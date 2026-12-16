#!/usr/bin/env node
/**
 * upgrade-admin-role.mjs
 * -----------------------------------------------------------------------------
 * Step 1: Complete & Unify the ADMIN Role (Permission-Aware Hub, Tasks, Ads,
 * Doctors & Facilities Directories, 8-Locale RTL/LTR Support, Routing Fixes).
 *
 * Idempotent & Windows-CRLF-safe.
 * Run on Windows:
 *   node upgrade-admin-role.mjs
 * Optional target directory override:
 *   MRI_TARGET_DIR=/path/to/repo node upgrade-admin-role.mjs
 */

import fs from 'node:fs'
import path from 'node:path'

const ROOT = process.env.MRI_TARGET_DIR
  ? path.resolve(process.env.MRI_TARGET_DIR)
  : process.cwd()

const stats = { created: 0, updated: 0, skipped: 0, warnings: [] }

function abs(rel) {
  return path.join(ROOT, rel)
}

function detectEol(text) {
  return text.includes('\r\n') ? '\r\n' : '\n'
}

function toLf(text) {
  return text.replace(/\r\n/g, '\n')
}

function toEol(text, eol) {
  const lf = toLf(text)
  return eol === '\r\n' ? lf.replace(/\n/g, '\r\n') : lf
}

function readUtf8(rel) {
  return fs.readFileSync(abs(rel), 'utf8')
}

function writeIfChanged(rel, nextContent) {
  const filePath = abs(rel)
  fs.mkdirSync(path.dirname(filePath), { recursive: true })
  if (!fs.existsSync(filePath)) {
    fs.writeFileSync(filePath, toEol(nextContent, '\n'), 'utf8')
    stats.created++
    return 'created'
  }
  const existing = fs.readFileSync(filePath, 'utf8')
  const eol = detectEol(existing)
  if (toLf(existing) === toLf(nextContent)) {
    stats.skipped++
    return 'skipped'
  }
  fs.writeFileSync(filePath, toEol(nextContent, eol), 'utf8')
  stats.updated++
  return 'updated'
}

function replaceExact(rel, guardCheck, target, replacement) {
  const filePath = abs(rel)
  if (!fs.existsSync(filePath)) {
    stats.warnings.push(`Missing file for patch: ${rel}`)
    return
  }
  const raw = fs.readFileSync(filePath, 'utf8')
  const eol = detectEol(raw)
  const lf = toLf(raw)
  if (guardCheck(lf)) {
    stats.skipped++
    return
  }
  const tLf = toLf(target)
  const rLf = toLf(replacement)
  if (!lf.includes(tLf)) {
    stats.warnings.push(`Target block not found in ${rel}`)
    return
  }
  const next = lf.replace(tLf, rLf)
  fs.writeFileSync(filePath, toEol(next, eol), 'utf8')
  stats.updated++
}

function mergeLocaleJson(rel, updater) {
  const filePath = abs(rel)
  if (!fs.existsSync(filePath)) {
    stats.warnings.push(`Missing locale file: ${rel}`)
    return
  }
  const raw = fs.readFileSync(filePath, 'utf8')
  const eol = detectEol(raw)
  const data = JSON.parse(raw)
  const before = JSON.stringify(data)
  updater(data)
  const after = JSON.stringify(data)
  if (before === after) {
    stats.skipped++
    return
  }
  fs.writeFileSync(filePath, toEol(`${JSON.stringify(data, null, 2)}\n`, eol), 'utf8')
  stats.updated++
}

// ============================================================================
// 1. API: Fix GET /api/admin/tasks (let assigned ADMINs read their own tasks)
// ============================================================================
writeIfChanged(
  'src/app/api/admin/tasks/route.ts',
`// src/app/api/admin/tasks/route.ts
import { NextRequest } from 'next/server'
import { requireOwnerAuth, requirePrivilegedAuth } from '@/infrastructure/auth/providers/role-guard'
import { hasAdminPermission, ADMIN_PERMISSION_KEYS } from '@/lib/admin/permissions'
import { prisma, db } from '@/lib/prisma'
import { ok, created, fromAppError, serverError } from '@/lib/api-response'
import { Role } from '@prisma/client'
import { UnauthorizedError } from '@/core/errors'
import { z } from 'zod'

const CreateSchema = z.object({
  assignedTo:  z.string().uuid(),
  title:       z.string().min(3).max(200),
  description: z.string().max(2000).optional(),
  category:    z.enum(['VERIFICATION','MODERATION','SUPPORT','OTHER']),
  priority:    z.enum(['LOW','MEDIUM','HIGH','URGENT']).default('MEDIUM'),
  dueDate:     z.string().datetime().optional(),
})

// GET — جلب المهام (كل أدمن يمكنه قراءة مهامه، والمالك أو من يملك canAssignTasks يمكنه عرض الكل)
export async function GET(req: NextRequest) {
  try {
    const auth = await requirePrivilegedAuth()
    if (!auth.success) return fromAppError(auth.error)

    const { userId, role } = auth.context
    const status = req.nextUrl.searchParams.get('status')
    const mineParam = req.nextUrl.searchParams.get('mine')
    const canViewAll =
      role === Role.OWNER ||
      (await hasAdminPermission(userId, role, ADMIN_PERMISSION_KEYS.canAssignTasks))

    if (mineParam === 'false' && !canViewAll) {
      return fromAppError(new UnauthorizedError('ليس لديك الصلاحية لعرض مهام الآخرين'))
    }

    const mine = mineParam === 'true' || !canViewAll

    const where: Record<string, unknown> = {}
    if (status && status !== 'ALL') where.status = status
    if (mine) where.assignedTo = userId

    const tasks = await db.adminTask.findMany({
      where,
      orderBy: [
        { priority: 'desc' },
        { createdAt: 'desc' },
      ],
      take: 100,
      include: {
        admin:    { select: { email: true, piUsername: true } },
        assigner: { select: { email: true, piUsername: true } },
      },
    })

    return ok(tasks)
  } catch (err) {
    console.error('[GET /api/admin/tasks]', err)
    return serverError()
  }
}

// POST — إنشاء مهمة جديدة (المالك فقط)
export async function POST(req: NextRequest) {
  try {
    const auth = await requireOwnerAuth()
    if (!auth.success) return fromAppError(auth.error)

    const body   = await req.json()
    const parsed = CreateSchema.safeParse(body)
    if (!parsed.success) return ok({ error: true, message: 'بيانات غير صحيحة' })

    // التحقق أن المُعيَّن أدمن
    const admin = await prisma.user.findUnique({
      where: { id: parsed.data.assignedTo },
      select: { role: true },
    })
    if (!admin || admin.role !== Role.ADMIN) {
      return ok({ error: true, message: 'المستخدم المحدد ليس مديراً' })
    }

    const task = await db.adminTask.create({
      data: {
        assignedTo:  parsed.data.assignedTo,
        assignedBy:  auth.context.userId,
        title:       parsed.data.title,
        description: parsed.data.description,
        category:    parsed.data.category,
        priority:    parsed.data.priority,
        dueDate:     parsed.data.dueDate ? new Date(parsed.data.dueDate) : undefined,
      },
    })

    // إشعار للأدمن
    await prisma.notification.create({
      data: {
        userId: parsed.data.assignedTo,
        title:  '📋 مهمة جديدة مُسنَدة إليك',
        body:   \`"\${parsed.data.title}" — الأولوية: \${parsed.data.priority}\`,
        type:   'TASK_ASSIGNED',
        data:   { taskId: task.id },
      },
    })

    return created({ id: task.id, message: 'تم إسناد المهمة' })
  } catch (err) {
    console.error('[POST /api/admin/tasks]', err)
    return serverError()
  }
}
`,
)

// ============================================================================
// 2. API: Upgrade GET /api/admin/stats (live queues + permission-safe revenue)
// ============================================================================
writeIfChanged(
  'src/app/api/admin/stats/route.ts',
`// src/app/api/admin/stats/route.ts
import { NextRequest } from 'next/server'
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

    const [
      totalUsers,
      totalDoctors,
      totalClients,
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
      prisma.doctorProfile.count({ where: { deletedAt: null } }),
      prisma.clientProfile.count({ where: { deletedAt: null } }),
      prisma.facilityProfile.count({ where: { deletedAt: null } }),
      prisma.doctorProfile.count({
        where: {
          approvalStatus: { in: ['PENDING', 'DOCUMENTS_REVIEW'] },
          deletedAt: null,
        },
      }),
      prisma.facilityProfile.count({
        where: {
          approvalStatus: { in: ['PENDING', 'DOCUMENTS_REVIEW'] },
          deletedAt: null,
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
// 3. API: GET /api/admin/doctors (filterable + searchable doctors list)
// ============================================================================
writeIfChanged(
  'src/app/api/admin/doctors/route.ts',
`// src/app/api/admin/doctors/route.ts
import { NextRequest } from 'next/server'
import { ApprovalStatus, Prisma } from '@prisma/client'
import { requireAdminPermission, ADMIN_PERMISSION_KEYS } from '@/lib/admin/permissions'
import { prisma } from '@/lib/prisma'
import { ok, fromAppError, serverError } from '@/lib/api-response'

const ALLOWED_STATUSES = new Set<string>([
  ApprovalStatus.PENDING,
  ApprovalStatus.DOCUMENTS_REVIEW,
  ApprovalStatus.APPROVED,
  ApprovalStatus.REJECTED,
])

export async function GET(req: NextRequest) {
  try {
    const auth = await requireAdminPermission(ADMIN_PERMISSION_KEYS.canViewVerification)
    if (!auth.success) return fromAppError(auth.error)

    const statusParam = (req.nextUrl.searchParams.get('status') ?? 'DOCUMENTS_REVIEW').toUpperCase()
    const search = req.nextUrl.searchParams.get('search')?.trim() ?? ''
    const page = Math.max(1, Number(req.nextUrl.searchParams.get('page') ?? 1) || 1)
    const limit = Math.min(100, Math.max(1, Number(req.nextUrl.searchParams.get('limit') ?? 25) || 25))
    const skip = (page - 1) * limit

    const where: Prisma.DoctorProfileWhereInput = { deletedAt: null }

    if (statusParam === 'PENDING_ALL') {
      where.approvalStatus = { in: [ApprovalStatus.PENDING, ApprovalStatus.DOCUMENTS_REVIEW] }
    } else if (statusParam !== 'ALL' && ALLOWED_STATUSES.has(statusParam)) {
      where.approvalStatus = statusParam as ApprovalStatus
    }

    if (search) {
      where.OR = [
        { firstName: { contains: search, mode: 'insensitive' } },
        { lastName: { contains: search, mode: 'insensitive' } },
        { specialization: { contains: search, mode: 'insensitive' } },
        { licenseNumber: { contains: search, mode: 'insensitive' } },
        { city: { contains: search, mode: 'insensitive' } },
        { user: { email: { contains: search, mode: 'insensitive' } } },
        { user: { piUsername: { contains: search, mode: 'insensitive' } } },
      ]
    }

    const [doctors, total] = await Promise.all([
      prisma.doctorProfile.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          firstName: true,
          lastName: true,
          specialization: true,
          licenseNumber: true,
          licenseExpiryDate: true,
          approvalStatus: true,
          approvalNotes: true,
          city: true,
          country: true,
          phone: true,
          createdAt: true,
          user: { select: { email: true, piUsername: true, isActive: true } },
          credentials: { where: { deletedAt: null }, select: { id: true } },
          verificationSessions: {
            orderBy: { updatedAt: 'desc' },
            take: 1,
            select: {
              id: true,
              currentState: true,
              score: { select: { finalScore: true, riskLevel: true } },
            },
          },
        },
      }),
      prisma.doctorProfile.count({ where }),
    ])

    return ok(
      doctors.map((d) => ({
        id: d.id,
        fullName: \`\${d.firstName} \${d.lastName}\`,
        specialization: d.specialization,
        licenseNumber: d.licenseNumber,
        licenseExpiryDate: d.licenseExpiryDate?.toISOString() ?? null,
        approvalStatus: d.approvalStatus,
        approvalNotes: d.approvalNotes,
        city: d.city,
        country: d.country,
        phone: d.phone,
        email: d.user.email,
        piUsername: d.user.piUsername,
        isActive: d.user.isActive,
        credentialsCount: d.credentials.length,
        sessionId: d.verificationSessions[0]?.id ?? null,
        sessionState: d.verificationSessions[0]?.currentState ?? null,
        finalScore:
          d.verificationSessions[0]?.score?.finalScore != null
            ? Number(d.verificationSessions[0].score.finalScore)
            : null,
        riskLevel: d.verificationSessions[0]?.score?.riskLevel ?? null,
        createdAt: d.createdAt.toISOString(),
      })),
      { total, page, limit },
    )
  } catch (err) {
    console.error('[GET /api/admin/doctors]', err)
    return serverError()
  }
}
`,
)

// ============================================================================
// 4. API: GET /api/admin/facilities (filterable + searchable facilities list)
// ============================================================================
writeIfChanged(
  'src/app/api/admin/facilities/route.ts',
`// src/app/api/admin/facilities/route.ts
import { NextRequest } from 'next/server'
import { ApprovalStatus, FacilityType, Prisma } from '@prisma/client'
import { requireAdminPermission, ADMIN_PERMISSION_KEYS } from '@/lib/admin/permissions'
import { prisma } from '@/lib/prisma'
import { ok, fromAppError, serverError } from '@/lib/api-response'
import { resolveStoredDocUrl } from '@/lib/storage/local-file-url'

const ALLOWED_STATUSES = new Set<string>([
  ApprovalStatus.PENDING,
  ApprovalStatus.DOCUMENTS_REVIEW,
  ApprovalStatus.APPROVED,
  ApprovalStatus.REJECTED,
])

const ALLOWED_TYPES = new Set<string>(Object.values(FacilityType))

export async function GET(req: NextRequest) {
  try {
    const auth = await requireAdminPermission(ADMIN_PERMISSION_KEYS.canViewVerification)
    if (!auth.success) return fromAppError(auth.error)

    const statusParam = (req.nextUrl.searchParams.get('status') ?? 'ALL').toUpperCase()
    const typeParam = (req.nextUrl.searchParams.get('type') ?? '').toUpperCase()
    const search = req.nextUrl.searchParams.get('search')?.trim() ?? ''
    const page = Math.max(1, Number(req.nextUrl.searchParams.get('page') ?? 1) || 1)
    const limit = Math.min(100, Math.max(1, Number(req.nextUrl.searchParams.get('limit') ?? 25) || 25))
    const skip = (page - 1) * limit

    const where: Prisma.FacilityProfileWhereInput = { deletedAt: null }

    if (statusParam === 'PENDING_ALL') {
      where.approvalStatus = { in: [ApprovalStatus.PENDING, ApprovalStatus.DOCUMENTS_REVIEW] }
    } else if (statusParam !== 'ALL' && ALLOWED_STATUSES.has(statusParam)) {
      where.approvalStatus = statusParam as ApprovalStatus
    }

    if (typeParam && ALLOWED_TYPES.has(typeParam)) {
      where.type = typeParam as FacilityType
    }

    if (search) {
      where.OR = [
        { name: { contains: search, mode: 'insensitive' } },
        { licenseNumber: { contains: search, mode: 'insensitive' } },
        { city: { contains: search, mode: 'insensitive' } },
        { email: { contains: search, mode: 'insensitive' } },
        { user: { email: { contains: search, mode: 'insensitive' } } },
        { user: { piUsername: { contains: search, mode: 'insensitive' } } },
      ]
    }

    const [facilities, total] = await Promise.all([
      prisma.facilityProfile.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          name: true,
          type: true,
          licenseNumber: true,
          licenseExpiryDate: true,
          approvalStatus: true,
          approvalNotes: true,
          city: true,
          country: true,
          phone: true,
          email: true,
          licenseDocUrl: true,
          ownershipDocUrl: true,
          createdAt: true,
          user: { select: { email: true, piUsername: true, isActive: true } },
          _count: { select: { doctors: { where: { isActive: true } } } },
        },
      }),
      prisma.facilityProfile.count({ where }),
    ])

    return ok(
      facilities.map((f) => ({
        id: f.id,
        name: f.name,
        type: f.type,
        licenseNumber: f.licenseNumber,
        licenseExpiryDate: f.licenseExpiryDate?.toISOString() ?? null,
        approvalStatus: f.approvalStatus,
        approvalNotes: f.approvalNotes,
        city: f.city,
        country: f.country,
        phone: f.phone,
        email: f.email ?? f.user.email,
        piUsername: f.user.piUsername,
        isActive: f.user.isActive,
        doctorsCount: f._count.doctors,
        hasOwnershipDoc: Boolean(resolveStoredDocUrl(f.ownershipDocUrl)),
        hasLicenseDoc: Boolean(resolveStoredDocUrl(f.licenseDocUrl)),
        createdAt: f.createdAt.toISOString(),
      })),
      { total, page, limit },
    )
  } catch (err) {
    console.error('[GET /api/admin/facilities]', err)
    return serverError()
  }
}
`,
)

// ============================================================================
// 5. PAGE: /admin/tasks — Admin My Assigned Tasks
// ============================================================================
writeIfChanged(
  'src/app/admin/tasks/page.tsx',
`'use client'

import { useCallback, useEffect, useState } from 'react'
import { useSession } from 'next-auth/react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import Navbar from '@/components/common/Navbar'
import { useAppLocale } from '@/hooks/useAppLocale'

interface AdminTaskRow {
  id: string
  title: string
  description?: string | null
  category: string
  priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT'
  status: 'OPEN' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED'
  notes?: string | null
  dueDate?: string | null
  completedAt?: string | null
  createdAt: string
  assigner?: { email?: string | null; piUsername?: string | null } | null
}

const PRIORITY_BADGE: Record<string, string> = {
  URGENT: 'bg-red-500/15 text-red-400 border-red-500/30',
  HIGH: 'bg-orange-500/15 text-orange-400 border-orange-500/30',
  MEDIUM: 'bg-amber-500/15 text-amber-400 border-amber-500/30',
  LOW: 'bg-slate-500/15 text-slate-300 border-slate-500/30',
}

const STATUS_BADGE: Record<string, string> = {
  OPEN: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
  IN_PROGRESS: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  COMPLETED: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  CANCELLED: 'bg-slate-500/15 text-slate-400 border-slate-500/30',
}

export default function AdminTasksPage() {
  const { data: session, status } = useSession()
  const router = useRouter()
  const { locale, dir, dateLocale } = useAppLocale()
  const t = useTranslations('adminPanel.tasks')

  const [tasks, setTasks] = useState<AdminTaskRow[]>([])
  const [filter, setFilter] = useState<'ALL' | 'OPEN' | 'IN_PROGRESS' | 'COMPLETED'>('ALL')
  const [loading, setLoading] = useState(true)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [notesDraft, setNotesDraft] = useState<Record<string, string>>({})
  const [banner, setBanner] = useState('')

  const loadTasks = useCallback(async () => {
    setLoading(true)
    try {
      const qs = filter === 'ALL' ? 'mine=true' : \`mine=true&status=\${filter}\`
      const res = await fetch(\`/api/admin/tasks?\${qs}\`, { cache: 'no-store' })
      const json = await res.json()
      if (json.success && Array.isArray(json.data)) {
        setTasks(json.data)
      } else {
        setTasks([])
      }
    } catch {
      setTasks([])
    } finally {
      setLoading(false)
    }
  }, [filter])

  useEffect(() => {
    if (status === 'unauthenticated') {
      router.push('/login')
      return
    }
    if (session && !['ADMIN', 'OWNER'].includes(session.user.role)) {
      router.push('/unauthorized')
      return
    }
    if (session) void loadTasks()
  }, [session, status, router, loadTasks])

  async function updateTask(id: string, nextStatus: 'IN_PROGRESS' | 'COMPLETED') {
    setBusyId(id)
    setBanner('')
    try {
      const notes = notesDraft[id]?.trim()
      const res = await fetch(\`/api/admin/tasks/\${id}\`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          status: nextStatus,
          ...(notes ? { notes } : {}),
        }),
      })
      const json = await res.json()
      if (!res.ok || !json.success || json.data?.error) {
        setBanner(json.data?.message ?? t('update_error'))
        return
      }
      setBanner(t('update_success'))
      await loadTasks()
    } catch {
      setBanner(t('update_error'))
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div className="min-h-screen bg-slate-950" dir={dir}>
      <Navbar locale={locale} />
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-10">
        <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
          <div>
            <Link href="/admin" className="text-slate-400 hover:text-white text-sm mb-2 inline-block">
              ← {t('back_to_admin')}
            </Link>
            <h1 className="text-2xl font-bold text-white">{t('title')}</h1>
            <p className="text-slate-400 text-sm mt-1">{t('subtitle')}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {(['ALL', 'OPEN', 'IN_PROGRESS', 'COMPLETED'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setFilter(st)}
                className={\`px-3.5 py-2 rounded-xl text-xs font-medium border transition-all \${
                  filter === st
                    ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300'
                    : 'bg-white/5 border-white/10 text-slate-400 hover:text-white'
                }\`}
              >
                {t(\`filter_\${st.toLowerCase()}\`)}
              </button>
            ))}
          </div>
        </div>

        {banner && (
          <div className="mb-5 px-4 py-3 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-emerald-300 text-sm">
            {banner}
          </div>
        )}

        {loading ? (
          <div className="flex justify-center py-20">
            <div className="animate-spin w-8 h-8 border-2 border-emerald-500 border-t-transparent rounded-full" />
          </div>
        ) : tasks.length === 0 ? (
          <div className="text-center py-20 bg-white/[0.03] border border-white/[0.08] rounded-2xl">
            <div className="text-4xl mb-3">📋</div>
            <p className="text-slate-400 text-sm">{t('empty')}</p>
          </div>
        ) : (
          <div className="space-y-4">
            {tasks.map((task) => {
              const draft = notesDraft[task.id] ?? task.notes ?? ''
              const isClosed = task.status === 'COMPLETED' || task.status === 'CANCELLED'
              return (
                <div
                  key={task.id}
                  className="bg-white/[0.03] border border-white/[0.08] rounded-2xl p-5 space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={\`px-2.5 py-0.5 rounded-full border text-xs font-medium \${PRIORITY_BADGE[task.priority] ?? PRIORITY_BADGE.MEDIUM}\`}
                        >
                          {t(\`priority_\${task.priority.toLowerCase()}\`)}
                        </span>
                        <span
                          className={\`px-2.5 py-0.5 rounded-full border text-xs font-medium \${STATUS_BADGE[task.status] ?? STATUS_BADGE.OPEN}\`}
                        >
                          {t(\`status_\${task.status.toLowerCase()}\`)}
                        </span>
                        <span className="text-xs text-slate-500">{task.category}</span>
                      </div>
                      <h3 className="text-white font-semibold text-base">{task.title}</h3>
                      {task.description && (
                        <p className="text-slate-300 text-sm whitespace-pre-wrap">{task.description}</p>
                      )}
                      <div className="flex flex-wrap items-center gap-4 text-xs text-slate-500 pt-1">
                        <span>
                          {t('assigned_at')}: {new Date(task.createdAt).toLocaleDateString(dateLocale)}
                        </span>
                        {task.dueDate && (
                          <span className="text-amber-300">
                            {t('due_at')}: {new Date(task.dueDate).toLocaleDateString(dateLocale)}
                          </span>
                        )}
                        {task.assigner && (
                          <span>
                            {t('assigned_by')}: {task.assigner.piUsername ? \`@\${task.assigner.piUsername}\` : task.assigner.email}
                          </span>
                        )}
                      </div>
                    </div>

                    {!isClosed && (
                      <div className="flex flex-wrap gap-2 shrink-0">
                        {task.status === 'OPEN' && (
                          <button
                            type="button"
                            disabled={busyId === task.id}
                            onClick={() => void updateTask(task.id, 'IN_PROGRESS')}
                            className="px-3.5 py-2 rounded-xl text-xs font-medium bg-amber-500/15 border border-amber-500/30 text-amber-300 hover:bg-amber-500/25 disabled:opacity-50"
                          >
                            {t('start_btn')}
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={busyId === task.id}
                          onClick={() => void updateTask(task.id, 'COMPLETED')}
                          className="px-3.5 py-2 rounded-xl text-xs font-medium bg-emerald-500/20 border border-emerald-500/35 text-emerald-300 hover:bg-emerald-500/30 disabled:opacity-50"
                        >
                          {t('complete_btn')}
                        </button>
                      </div>
                    )}
                  </div>

                  {!isClosed ? (
                    <div>
                      <textarea
                        rows={2}
                        value={draft}
                        onChange={(e) =>
                          setNotesDraft((prev) => ({ ...prev, [task.id]: e.target.value }))
                        }
                        placeholder={t('notes_placeholder')}
                        className="w-full bg-white/5 border border-white/10 rounded-xl px-3.5 py-2 text-white text-xs placeholder-slate-500 focus:outline-none focus:border-emerald-500/50 resize-none"
                      />
                    </div>
                  ) : (
                    task.notes && (
                      <div className="px-3.5 py-2 rounded-xl bg-white/[0.02] border border-white/5 text-xs text-slate-300">
                        {task.notes}
                      </div>
                    )
                  )}
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
`,
)

// ============================================================================
// 6. PAGE: /admin/ads — Paid Ads Moderation for ADMIN (canModerateContent)
// ============================================================================
writeIfChanged(
  'src/app/admin/ads/page.tsx',
`'use client'

import { useCallback, useEffect, useState } from 'react'
import { useSession } from 'next-auth/react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import Navbar from '@/components/common/Navbar'
import { useAppLocale } from '@/hooks/useAppLocale'

interface AdRow {
  id: string
  title: string
  description?: string | null
  linkUrl: string
  advertiserName: string
  advertiserEmail?: string | null
  advertiserPhone?: string | null
  imageUrl?: string | null
  status: string
  pricePi?: number | null
  durationDays?: number | null
  adPlan?: string | null
  paidAt?: string | null
  clickCount: number
  createdAt: string
  rejectionReason?: string | null
}

const STATUS_COLORS: Record<string, string> = {
  PENDING_PAYMENT: 'bg-slate-500/15 text-slate-300 border-slate-500/30',
  PENDING_REVIEW: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  ACTIVE: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  PAUSED: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
  EXPIRED: 'bg-slate-500/15 text-slate-400 border-slate-500/30',
  REJECTED: 'bg-red-500/15 text-red-400 border-red-500/30',
}

export default function AdminAdsPage() {
  const { data: session, status } = useSession()
  const router = useRouter()
  const { locale, dir, dateLocale } = useAppLocale()
  const t = useTranslations('adminPanel.ads')

  const [ads, setAds] = useState<AdRow[]>([])
  const [filter, setFilter] = useState<'PENDING_REVIEW' | 'ACTIVE' | 'PAUSED' | 'REJECTED' | 'ALL'>('PENDING_REVIEW')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [msg, setMsg] = useState('')
  const [rejectId, setRejectId] = useState<string | null>(null)
  const [rejectReason, setRejectReason] = useState('')
  const [busyId, setBusyId] = useState<string | null>(null)

  const loadAds = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const res = await fetch('/api/admin/ads', { cache: 'no-store' })
      const json = await res.json()
      if (!res.ok || !json.success) {
        setError(json.error?.message ?? t('load_error'))
        setAds([])
        return
      }
      setAds(Array.isArray(json.data) ? json.data : [])
    } catch {
      setError(t('load_error'))
    } finally {
      setLoading(false)
    }
  }, [t])

  useEffect(() => {
    if (status === 'unauthenticated') {
      router.push('/login')
      return
    }
    if (session && !['ADMIN', 'OWNER'].includes(session.user.role)) {
      router.push('/unauthorized')
      return
    }
    if (session) void loadAds()
  }, [session, status, router, loadAds])

  async function reviewAd(
    id: string,
    action: 'approve' | 'reject' | 'pause',
    extra?: { rejectionReason?: string },
  ) {
    setBusyId(id)
    setMsg('')
    try {
      const res = await fetch('/api/admin/ads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, action, ...extra }),
      })
      const json = await res.json()
      if (!res.ok || !json.success || json.data?.error) {
        setMsg(json.data?.message ?? json.error?.message ?? t('action_error'))
        return
      }
      setRejectId(null)
      setRejectReason('')
      setMsg(t(\`action_\${action}_done\`))
      await loadAds()
    } catch {
      setMsg(t('action_error'))
    } finally {
      setBusyId(null)
    }
  }

  const visible = filter === 'ALL' ? ads : ads.filter((a) => a.status === filter)

  return (
    <div className="min-h-screen bg-slate-950" dir={dir}>
      <Navbar locale={locale} />
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-10">
        <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
          <div>
            <Link href="/admin" className="text-slate-400 hover:text-white text-sm mb-2 inline-block">
              ← {t('back_to_admin')}
            </Link>
            <h1 className="text-2xl font-bold text-white">{t('title')}</h1>
            <p className="text-slate-400 text-sm mt-1">{t('subtitle')}</p>
          </div>
          {session?.user?.role === 'OWNER' && (
            <Link
              href="/owner/ads"
              className="px-4 py-2 rounded-xl text-xs font-medium bg-amber-500/15 border border-amber-500/30 text-amber-300 hover:bg-amber-500/25"
            >
              {t('owner_pricing_link')}
            </Link>
          )}
        </div>

        <div className="flex flex-wrap gap-2 mb-6">
          {(['PENDING_REVIEW', 'ACTIVE', 'PAUSED', 'REJECTED', 'ALL'] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setFilter(st)}
              className={\`px-3.5 py-2 rounded-xl text-xs font-medium border transition-all \${
                filter === st
                  ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300'
                  : 'bg-white/5 border-white/10 text-slate-400 hover:text-white'
              }\`}
            >
              {t(\`status_\${st.toLowerCase()}\`)} (
              {st === 'ALL' ? ads.length : ads.filter((a) => a.status === st).length})
            </button>
          ))}
        </div>

        {msg && (
          <div className="mb-5 px-4 py-3 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-emerald-300 text-sm">
            {msg}
          </div>
        )}

        {error ? (
          <div className="p-6 rounded-2xl bg-red-500/10 border border-red-500/25 text-red-300 text-sm">
            {error}
          </div>
        ) : loading ? (
          <div className="flex justify-center py-20">
            <div className="animate-spin w-8 h-8 border-2 border-emerald-500 border-t-transparent rounded-full" />
          </div>
        ) : visible.length === 0 ? (
          <div className="text-center py-20 bg-white/[0.03] border border-white/[0.08] rounded-2xl">
            <div className="text-4xl mb-3">📢</div>
            <p className="text-slate-400 text-sm">{t('empty')}</p>
          </div>
        ) : (
          <div className="space-y-4">
            {visible.map((ad) => (
              <div
                key={ad.id}
                className="bg-white/[0.03] border border-white/[0.08] rounded-2xl p-5 space-y-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="space-y-1.5 flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={\`px-2.5 py-0.5 rounded-full border text-xs font-medium \${STATUS_COLORS[ad.status] ?? STATUS_COLORS.PENDING_PAYMENT}\`}
                      >
                        {t(\`status_\${ad.status.toLowerCase()}\`)}
                      </span>
                      {ad.pricePi != null && (
                        <span className="text-xs text-amber-300 font-mono">
                          {ad.pricePi} π · {ad.durationDays ?? 30}d
                        </span>
                      )}
                      {ad.paidAt && (
                        <span className="text-xs text-emerald-400">✓ {t('paid')}</span>
                      )}
                    </div>
                    <h3 className="text-white font-semibold text-base">{ad.title}</h3>
                    {ad.description && <p className="text-slate-300 text-sm">{ad.description}</p>}
                    <div className="flex flex-wrap gap-4 text-xs text-slate-400 pt-1">
                      <span>👤 {ad.advertiserName}</span>
                      {ad.advertiserEmail && <span>📧 {ad.advertiserEmail}</span>}
                      <span>🖱️ {ad.clickCount}</span>
                      <span>📅 {new Date(ad.createdAt).toLocaleDateString(dateLocale)}</span>
                    </div>
                    <a
                      href={ad.linkUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="text-xs text-sky-400 hover:underline break-all inline-block"
                    >
                      🔗 {ad.linkUrl}
                    </a>
                    {ad.rejectionReason && (
                      <p className="text-xs text-red-400">{ad.rejectionReason}</p>
                    )}
                  </div>

                  <div className="flex flex-wrap gap-2 shrink-0">
                    {ad.status === 'PENDING_REVIEW' && (
                      <>
                        <button
                          type="button"
                          disabled={busyId === ad.id}
                          onClick={() => void reviewAd(ad.id, 'approve')}
                          className="px-3.5 py-2 rounded-xl text-xs font-medium bg-emerald-500/20 border border-emerald-500/35 text-emerald-300 hover:bg-emerald-500/30 disabled:opacity-50"
                        >
                          ✅ {t('approve')}
                        </button>
                        <button
                          type="button"
                          disabled={busyId === ad.id}
                          onClick={() => setRejectId(rejectId === ad.id ? null : ad.id)}
                          className="px-3.5 py-2 rounded-xl text-xs font-medium bg-red-500/15 border border-red-500/30 text-red-400 hover:bg-red-500/25 disabled:opacity-50"
                        >
                          ❌ {t('reject')}
                        </button>
                      </>
                    )}
                    {ad.status === 'ACTIVE' && (
                      <button
                        type="button"
                        disabled={busyId === ad.id}
                        onClick={() => void reviewAd(ad.id, 'pause')}
                        className="px-3.5 py-2 rounded-xl text-xs font-medium bg-amber-500/15 border border-amber-500/30 text-amber-300 hover:bg-amber-500/25 disabled:opacity-50"
                      >
                        ⏸ {t('pause')}
                      </button>
                    )}
                  </div>
                </div>

                {rejectId === ad.id && (
                  <div className="p-4 rounded-xl bg-red-500/5 border border-red-500/20 space-y-3">
                    <textarea
                      rows={2}
                      value={rejectReason}
                      onChange={(e) => setRejectReason(e.target.value)}
                      placeholder={t('reject_placeholder')}
                      className="w-full bg-white/5 border border-white/10 rounded-xl px-3.5 py-2 text-white text-sm resize-none focus:outline-none focus:border-red-500/40"
                    />
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={busyId === ad.id || !rejectReason.trim()}
                        onClick={() =>
                          void reviewAd(ad.id, 'reject', { rejectionReason: rejectReason.trim() })
                        }
                        className="px-4 py-2 rounded-xl bg-red-500/20 border border-red-500/30 text-red-300 text-xs font-medium disabled:opacity-50"
                      >
                        {t('confirm_reject')}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setRejectId(null)
                          setRejectReason('')
                        }}
                        className="px-4 py-2 rounded-xl bg-white/5 border border-white/10 text-slate-400 text-xs"
                      >
                        {t('cancel')}
                      </button>
                    </div>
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
`,
)

// ============================================================================
// 7. PAGE: /admin/facilities — Filterable Facilities Directory for ADMIN
// ============================================================================
writeIfChanged(
  'src/app/admin/facilities/page.tsx',
`'use client'

import { useCallback, useEffect, useState } from 'react'
import { useSession } from 'next-auth/react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import Navbar from '@/components/common/Navbar'
import { useAppLocale } from '@/hooks/useAppLocale'

interface FacilityRow {
  id: string
  name: string
  type: string
  licenseNumber: string
  licenseExpiryDate?: string | null
  approvalStatus: string
  approvalNotes?: string | null
  city: string
  country: string
  phone?: string | null
  email?: string | null
  piUsername?: string | null
  doctorsCount: number
  hasOwnershipDoc: boolean
  hasLicenseDoc: boolean
  createdAt: string
}

const STATUS_BADGE: Record<string, string> = {
  DOCUMENTS_REVIEW: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  PENDING: 'bg-slate-500/15 text-slate-300 border-slate-500/30',
  APPROVED: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  REJECTED: 'bg-red-500/15 text-red-400 border-red-500/30',
}

function expiryBadgeState(iso?: string | null): 'expired' | 'soon' | null {
  if (!iso) return null
  const ms = new Date(iso).getTime() - Date.now()
  if (Number.isNaN(ms)) return null
  if (ms < 0) return 'expired'
  if (ms <= 30 * 24 * 60 * 60 * 1000) return 'soon'
  return null
}

export default function AdminFacilitiesPage() {
  const { data: session, status } = useSession()
  const router = useRouter()
  const { locale, dir, dateLocale } = useAppLocale()
  const t = useTranslations('adminPanel.facilities')

  const [facilities, setFacilities] = useState<FacilityRow[]>([])
  const [total, setTotal] = useState(0)
  const [filter, setFilter] = useState<'PENDING_ALL' | 'APPROVED' | 'REJECTED' | 'ALL'>('PENDING_ALL')
  const [search, setSearch] = useState('')
  const [loading, setLoading] = useState(true)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [rejectId, setRejectId] = useState<string | null>(null)
  const [rejectReason, setRejectReason] = useState('')
  const [banner, setBanner] = useState('')

  const loadFacilities = useCallback(async () => {
    setLoading(true)
    try {
      const qs = new URLSearchParams({ status: filter, limit: '50' })
      if (search.trim()) qs.set('search', search.trim())
      const res = await fetch(\`/api/admin/facilities?\${qs.toString()}\`, { cache: 'no-store' })
      const json = await res.json()
      setFacilities(Array.isArray(json.data) ? json.data : [])
      setTotal(json.meta?.total ?? 0)
    } catch {
      setFacilities([])
    } finally {
      setLoading(false)
    }
  }, [filter, search])

  useEffect(() => {
    if (status === 'unauthenticated') {
      router.push('/login')
      return
    }
    if (session && !['ADMIN', 'OWNER'].includes(session.user.role)) {
      router.push('/unauthorized')
      return
    }
    if (session) void loadFacilities()
  }, [session, status, router, loadFacilities])

  async function handleAction(id: string, action: 'approve' | 'reject', notes?: string) {
    setBusyId(id)
    setBanner('')
    try {
      const res = await fetch(\`/api/admin/facilities/\${id}/approve\`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, ...(notes ? { notes } : {}) }),
      })
      const json = await res.json()
      if (!res.ok || json.data?.error) {
        setBanner(json.data?.message ?? json.error?.message ?? t('action_error'))
        return
      }
      setRejectId(null)
      setRejectReason('')
      setBanner(action === 'approve' ? t('approved_msg') : t('rejected_msg'))
      await loadFacilities()
    } catch {
      setBanner(t('action_error'))
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div className="min-h-screen bg-slate-950" dir={dir}>
      <Navbar locale={locale} />
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-10">
        <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
          <div>
            <Link href="/admin" className="text-slate-400 hover:text-white text-sm mb-2 inline-block">
              ← {t('back_to_admin')}
            </Link>
            <h1 className="text-2xl font-bold text-white">{t('title')}</h1>
            <p className="text-slate-400 text-sm mt-1">{t('count_label', { count: total })}</p>
          </div>
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('search_placeholder')}
            className="w-full sm:w-64 bg-white/5 border border-white/10 rounded-xl px-4 py-2 text-white text-sm placeholder-slate-500 focus:outline-none focus:border-emerald-500/50"
          />
        </div>

        <div className="flex flex-wrap gap-2 mb-6">
          {(['PENDING_ALL', 'APPROVED', 'REJECTED', 'ALL'] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setFilter(st)}
              className={\`px-3.5 py-2 rounded-xl text-xs font-medium border transition-all \${
                filter === st
                  ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300'
                  : 'bg-white/5 border-white/10 text-slate-400 hover:text-white'
              }\`}
            >
              {t(\`filter_\${st.toLowerCase()}\`)}
            </button>
          ))}
        </div>

        {banner && (
          <div className="mb-5 px-4 py-3 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-emerald-300 text-sm">
            {banner}
          </div>
        )}

        {loading ? (
          <div className="flex justify-center py-20">
            <div className="animate-spin w-8 h-8 border-2 border-emerald-500 border-t-transparent rounded-full" />
          </div>
        ) : facilities.length === 0 ? (
          <div className="text-center py-20 bg-white/[0.03] border border-white/[0.08] rounded-2xl">
            <div className="text-4xl mb-3">🏥</div>
            <p className="text-slate-400 text-sm">{t('empty')}</p>
          </div>
        ) : (
          <div className="space-y-4">
            {facilities.map((fac) => {
              const expState = expiryBadgeState(fac.licenseExpiryDate)
              const isPending =
                fac.approvalStatus === 'PENDING' || fac.approvalStatus === 'DOCUMENTS_REVIEW'
              return (
                <div
                  key={fac.id}
                  className="bg-white/[0.03] border border-white/[0.08] rounded-2xl p-5 space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div className="space-y-1.5 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={\`px-2.5 py-0.5 rounded-full border text-xs font-medium \${STATUS_BADGE[fac.approvalStatus] ?? STATUS_BADGE.PENDING}\`}
                        >
                          {t(\`status_\${fac.approvalStatus.toLowerCase()}\`)}
                        </span>
                        <span className="text-xs px-2 py-0.5 rounded-full bg-white/5 text-slate-300">
                          {fac.type}
                        </span>
                        {expState === 'expired' && (
                          <span className="text-xs px-2 py-0.5 rounded-full bg-red-500/15 border border-red-500/30 text-red-400">
                            ⚠️ {t('license_expired')}
                          </span>
                        )}
                        {expState === 'soon' && (
                          <span className="text-xs px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/30 text-amber-300">
                            ⏳ {t('license_expiring_soon')}
                          </span>
                        )}
                      </div>
                      <h3 className="text-white font-semibold text-base">{fac.name}</h3>
                      <div className="flex flex-wrap gap-4 text-xs text-slate-400">
                        <span>📍 {fac.city}, {fac.country}</span>
                        <span>🪪 {fac.licenseNumber}</span>
                        <span>👨‍⚕️ {fac.doctorsCount}</span>
                        <span>📧 {fac.piUsername ? \`@\${fac.piUsername}\` : fac.email}</span>
                        <span>📅 {new Date(fac.createdAt).toLocaleDateString(dateLocale)}</span>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-2 shrink-0">
                      <Link
                        href={\`/admin/facilities/\${fac.id}/verify\`}
                        className="px-3.5 py-2 rounded-xl text-xs font-medium bg-white/5 hover:bg-white/10 border border-white/10 text-slate-200"
                      >
                        📄 {t('review_docs')}
                      </Link>
                      {isPending && (
                        <>
                          <button
                            type="button"
                            disabled={busyId === fac.id}
                            onClick={() => void handleAction(fac.id, 'approve')}
                            className="px-3.5 py-2 rounded-xl text-xs font-medium bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/35 text-emerald-300 disabled:opacity-50"
                          >
                            ✓ {t('approve')}
                          </button>
                          <button
                            type="button"
                            disabled={busyId === fac.id}
                            onClick={() => setRejectId(rejectId === fac.id ? null : fac.id)}
                            className="px-3.5 py-2 rounded-xl text-xs font-medium bg-red-500/15 hover:bg-red-500/25 border border-red-500/30 text-red-400 disabled:opacity-50"
                          >
                            ✗ {t('reject')}
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {rejectId === fac.id && (
                    <div className="p-4 rounded-xl bg-red-500/5 border border-red-500/20 space-y-3">
                      <textarea
                        rows={2}
                        value={rejectReason}
                        onChange={(e) => setRejectReason(e.target.value)}
                        placeholder={t('reject_placeholder')}
                        className="w-full bg-white/5 border border-white/10 rounded-xl px-3.5 py-2 text-white text-sm resize-none focus:outline-none focus:border-red-500/40"
                      />
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={busyId === fac.id || !rejectReason.trim()}
                          onClick={() =>
                            void handleAction(fac.id, 'reject', rejectReason.trim())
                          }
                          className="px-4 py-2 rounded-xl bg-red-500/20 border border-red-500/30 text-red-300 text-xs font-medium disabled:opacity-50"
                        >
                          {t('confirm_reject')}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setRejectId(null)
                            setRejectReason('')
                          }}
                          className="px-4 py-2 rounded-xl bg-white/5 border border-white/10 text-slate-400 text-xs"
                        >
                          {t('cancel')}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
`,
)

// ============================================================================
// 8. PAGE: /admin/doctors — Fix broken filters, add search + inline reject
// ============================================================================
writeIfChanged(
  'src/app/admin/doctors/page.tsx',
`'use client'

import { useState, useEffect, useCallback } from 'react'
import { useSession } from 'next-auth/react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import Navbar from '@/components/common/Navbar'
import { useAppLocale } from '@/hooks/useAppLocale'

interface DoctorRow {
  id: string
  fullName: string
  specialization: string
  licenseNumber: string
  licenseExpiryDate?: string | null
  credentialsCount: number
  city?: string | null
  country: string
  email?: string | null
  piUsername?: string | null
  approvalStatus: string
  sessionId?: string | null
  finalScore?: number | null
  riskLevel?: string | null
  createdAt: string
}

const STATUS_BADGE: Record<string, string> = {
  DOCUMENTS_REVIEW: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  APPROVED: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  REJECTED: 'bg-red-500/15 text-red-400 border-red-500/30',
  PENDING: 'bg-slate-500/15 text-slate-300 border-slate-500/30',
}

function expiryBadgeState(iso?: string | null): 'expired' | 'soon' | null {
  if (!iso) return null
  const ms = new Date(iso).getTime() - Date.now()
  if (Number.isNaN(ms)) return null
  if (ms < 0) return 'expired'
  if (ms <= 30 * 24 * 60 * 60 * 1000) return 'soon'
  return null
}

export default function AdminDoctorsPage() {
  const { data: session, status } = useSession()
  const router = useRouter()
  const { locale, dir, dateLocale } = useAppLocale()
  const t = useTranslations('adminPanel.doctors')

  const [doctors, setDoctors] = useState<DoctorRow[]>([])
  const [total, setTotal] = useState(0)
  const [isLoading, setIsLoading] = useState(true)
  const [filter, setFilter] = useState<'PENDING_ALL' | 'DOCUMENTS_REVIEW' | 'APPROVED' | 'REJECTED' | 'ALL'>('PENDING_ALL')
  const [search, setSearch] = useState('')
  const [busyId, setBusyId] = useState<string | null>(null)
  const [rejectId, setRejectId] = useState<string | null>(null)
  const [rejectNotes, setRejectNotes] = useState('')
  const [banner, setBanner] = useState('')

  const loadDoctors = useCallback(async () => {
    setIsLoading(true)
    try {
      const qs = new URLSearchParams({ status: filter, limit: '50' })
      if (search.trim()) qs.set('search', search.trim())
      const res = await fetch(\`/api/admin/doctors?\${qs.toString()}\`, { cache: 'no-store' })
      const data = await res.json()
      setDoctors(Array.isArray(data.data) ? data.data : [])
      setTotal(data.meta?.total ?? 0)
    } catch {
      setDoctors([])
    } finally {
      setIsLoading(false)
    }
  }, [filter, search])

  useEffect(() => {
    if (status === 'unauthenticated') {
      router.push('/login')
      return
    }
    if (session && !['ADMIN', 'OWNER'].includes(session.user.role)) {
      router.push('/unauthorized')
      return
    }
    if (session) void loadDoctors()
  }, [session, status, filter, search, router, loadDoctors])

  async function handleAction(doctorId: string, action: 'approve' | 'reject', notes?: string) {
    setBusyId(doctorId)
    setBanner('')
    try {
      const res = await fetch(\`/api/admin/doctors/\${doctorId}/approve\`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, ...(notes ? { notes } : {}) }),
      })
      const json = await res.json()
      if (!res.ok || json.data?.error) {
        setBanner(json.data?.message ?? json.error?.message ?? t('action_error'))
        return
      }
      setRejectId(null)
      setRejectNotes('')
      setBanner(action === 'approve' ? t('approved_msg') : t('rejected_msg'))
      await loadDoctors()
    } catch {
      setBanner(t('action_error'))
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div className="min-h-screen bg-slate-950" dir={dir}>
      <Navbar locale={locale} />
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-10">
        <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
          <div>
            <Link href="/admin" className="text-slate-400 hover:text-white text-sm mb-2 inline-block">
              ← {t('back_to_admin')}
            </Link>
            <h1 className="text-2xl font-bold text-white">{t('title')}</h1>
            <p className="text-slate-400 text-sm mt-1">{t('count_label', { count: total })}</p>
          </div>
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('search_placeholder')}
            className="w-full sm:w-64 bg-white/5 border border-white/10 rounded-xl px-4 py-2 text-white text-sm placeholder-slate-500 focus:outline-none focus:border-emerald-500/50"
          />
        </div>

        <div className="flex flex-wrap gap-2 mb-6">
          {(['PENDING_ALL', 'DOCUMENTS_REVIEW', 'APPROVED', 'REJECTED', 'ALL'] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setFilter(st)}
              className={\`px-3.5 py-2 rounded-xl text-xs font-medium border transition-all \${
                filter === st
                  ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300'
                  : 'bg-white/5 border-white/10 text-slate-400 hover:text-white'
              }\`}
            >
              {t(\`filter_\${st.toLowerCase()}\`)}
            </button>
          ))}
        </div>

        {banner && (
          <div className="mb-5 px-4 py-3 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-emerald-300 text-sm">
            {banner}
          </div>
        )}

        {isLoading ? (
          <div className="flex justify-center py-20">
            <div className="animate-spin w-8 h-8 border-2 border-emerald-500 border-t-transparent rounded-full" />
          </div>
        ) : doctors.length === 0 ? (
          <div className="text-center py-20 bg-white/[0.03] border border-white/[0.08] rounded-2xl">
            <div className="text-5xl mb-4">✅</div>
            <p className="text-slate-400 text-sm">{t('empty')}</p>
          </div>
        ) : (
          <div className="space-y-4">
            {doctors.map((doctor) => {
              const expState = expiryBadgeState(doctor.licenseExpiryDate)
              const isPending =
                doctor.approvalStatus === 'PENDING' || doctor.approvalStatus === 'DOCUMENTS_REVIEW'
              return (
                <div
                  key={doctor.id}
                  className="bg-white/[0.03] border border-white/[0.08] rounded-2xl p-5 space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div className="flex items-start gap-4 min-w-0 flex-1">
                      <div className="w-12 h-12 rounded-xl bg-emerald-500/10 flex items-center justify-center text-emerald-400 font-bold text-lg flex-shrink-0">
                        {doctor.fullName[0] ?? 'D'}
                      </div>
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-white font-semibold">{doctor.fullName}</h3>
                          <span
                            className={\`px-2.5 py-0.5 rounded-full border text-xs font-medium \${STATUS_BADGE[doctor.approvalStatus] ?? STATUS_BADGE.PENDING}\`}
                          >
                            {t(\`status_\${doctor.approvalStatus.toLowerCase()}\`)}
                          </span>
                          {expState === 'expired' && (
                            <span className="text-xs px-2 py-0.5 rounded-full bg-red-500/15 border border-red-500/30 text-red-400">
                              ⚠️ {t('license_expired')}
                            </span>
                          )}
                          {expState === 'soon' && (
                            <span className="text-xs px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/30 text-amber-300">
                              ⏳ {t('license_expiring_soon')}
                            </span>
                          )}
                          {doctor.finalScore != null && (
                            <span className="text-xs px-2 py-0.5 rounded-full bg-sky-500/15 border border-sky-500/25 text-sky-300 font-mono">
                              AI: {Math.round(doctor.finalScore)}%
                            </span>
                          )}
                        </div>
                        <p className="text-slate-400 text-xs">
                          {doctor.specialization} · {doctor.city ? \`\${doctor.city}, \${doctor.country}\` : doctor.country}
                        </p>
                        <div className="flex flex-wrap gap-4 text-xs text-slate-500">
                          <span>🪪 {doctor.licenseNumber}</span>
                          <span>🎓 {doctor.credentialsCount}</span>
                          <span>📧 {doctor.piUsername ? \`@\${doctor.piUsername}\` : doctor.email}</span>
                          <span>📅 {new Date(doctor.createdAt).toLocaleDateString(dateLocale)}</span>
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-2 shrink-0">
                      {doctor.sessionId && (
                        <Link
                          href={\`/admin/verification-v2/\${doctor.sessionId}\`}
                          className="px-3 py-1.5 bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/30 text-sky-300 rounded-xl text-xs transition-all"
                        >
                          🛡️ v2
                        </Link>
                      )}
                      <Link
                        href={\`/admin/doctors/\${doctor.id}/verify\`}
                        className="px-3 py-1.5 bg-white/5 hover:bg-white/10 border border-white/10 text-slate-300 rounded-xl text-xs transition-all"
                      >
                        📄 {t('review_docs')}
                      </Link>
                      {isPending && (
                        <>
                          <button
                            type="button"
                            disabled={busyId === doctor.id}
                            onClick={() => void handleAction(doctor.id, 'approve')}
                            className="px-3 py-1.5 bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/30 text-emerald-400 rounded-xl text-xs font-medium transition-all disabled:opacity-50"
                          >
                            ✓ {t('approve')}
                          </button>
                          <button
                            type="button"
                            disabled={busyId === doctor.id}
                            onClick={() => setRejectId(rejectId === doctor.id ? null : doctor.id)}
                            className="px-3 py-1.5 bg-red-500/10 hover:bg-red-500/20 border border-red-500/20 text-red-400 rounded-xl text-xs transition-all disabled:opacity-50"
                          >
                            ✗ {t('reject')}
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {rejectId === doctor.id && (
                    <div className="p-4 rounded-xl bg-red-500/5 border border-red-500/20 space-y-3">
                      <textarea
                        rows={2}
                        value={rejectNotes}
                        onChange={(e) => setRejectNotes(e.target.value)}
                        placeholder={t('reject_placeholder')}
                        className="w-full bg-white/5 border border-white/10 rounded-xl px-3.5 py-2 text-white text-sm resize-none focus:outline-none focus:border-red-500/40"
                      />
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={busyId === doctor.id || !rejectNotes.trim()}
                          onClick={() =>
                            void handleAction(doctor.id, 'reject', rejectNotes.trim())
                          }
                          className="px-4 py-2 rounded-xl bg-red-500/20 border border-red-500/30 text-red-300 text-xs font-medium disabled:opacity-50"
                        >
                          {t('confirm_reject')}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setRejectId(null)
                            setRejectNotes('')
                          }}
                          className="px-4 py-2 rounded-xl bg-white/5 border border-white/10 text-slate-400 text-xs"
                        >
                          {t('cancel')}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
`,
)

// ============================================================================
// 9. PAGE: /admin — Permission-aware Unified Admin Hub
// ============================================================================
writeIfChanged(
  'src/app/admin/page.tsx',
`'use client'

import { useEffect, useState } from 'react'
import { useSession } from 'next-auth/react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import Navbar from '@/components/common/Navbar'
import { useAppLocale } from '@/hooks/useAppLocale'

interface AdminStats {
  totalUsers: number
  totalDoctors: number
  totalClients: number
  totalFacilities: number
  pendingDoctors: number
  pendingFacilities: number
  pendingPublications: number
  pendingAds: number
  pendingReports: number
  openTickets: number
  pendingWithdrawals: number
  pendingRefunds: number
  suspiciousDocs: number
  myOpenTasks: number
  totalAppointments: number
  completedAppointments: number
  totalReviews: number
  platformRevenue: number | null
}

interface QuickAction {
  key: string
  icon: string
  href: string
  perm?: string
  badge?: number
}

export default function AdminDashboard() {
  const { data: session, status } = useSession()
  const router = useRouter()
  const { locale, dir } = useAppLocale()
  const t = useTranslations('adminPanel.hub')

  const [stats, setStats] = useState<AdminStats | null>(null)
  const [permissions, setPermissions] = useState<string[]>([])
  const [isLoading, setIsLoading] = useState(true)

  const role = session?.user?.role
  const isOwner = role === 'OWNER'

  useEffect(() => {
    if (status === 'unauthenticated') {
      router.push('/login')
      return
    }
    if (session && !['ADMIN', 'OWNER'].includes(session.user.role)) {
      router.push('/unauthorized')
      return
    }
    if (!session) return

    Promise.all([
      fetch('/api/admin/stats', { cache: 'no-store' }).then((r) => r.json()).catch(() => null),
      fetch('/api/admin/permissions', { cache: 'no-store' }).then((r) => r.json()).catch(() => null),
    ])
      .then(([sJson, pJson]) => {
        if (sJson?.success && sJson.data) setStats(sJson.data)
        if (pJson?.success && Array.isArray(pJson.data?.permissions)) {
          setPermissions(pJson.data.permissions)
        }
      })
      .finally(() => setIsLoading(false))
  }, [session, status, router])

  if (isLoading) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center">
        <div className="animate-spin w-8 h-8 border-2 border-emerald-500 border-t-transparent rounded-full" />
      </div>
    )
  }

  const can = (perm?: string) => {
    if (!perm) return true
    if (isOwner) return true
    return permissions.includes(perm)
  }

  const cards = [
    {
      title: t('card_pending_doctors'),
      value: stats?.pendingDoctors ?? 0,
      icon: '⏳',
      color: 'border-amber-500/30 bg-amber-500/10',
      textColor: 'text-amber-400',
      link: '/dashboard/admin/pending',
      urgent: (stats?.pendingDoctors ?? 0) > 0,
    },
    {
      title: t('card_pending_facilities'),
      value: stats?.pendingFacilities ?? 0,
      icon: '🏥',
      color: 'border-blue-500/30 bg-blue-500/10',
      textColor: 'text-blue-400',
      link: '/admin/facilities',
      urgent: (stats?.pendingFacilities ?? 0) > 0,
    },
    {
      title: t('card_my_tasks'),
      value: stats?.myOpenTasks ?? 0,
      icon: '📋',
      color: 'border-sky-500/30 bg-sky-500/10',
      textColor: 'text-sky-300',
      link: '/admin/tasks',
      urgent: (stats?.myOpenTasks ?? 0) > 0,
    },
    {
      title: t('card_open_tickets'),
      value: stats?.openTickets ?? 0,
      icon: '🎫',
      color: 'border-teal-500/30 bg-teal-500/10',
      textColor: 'text-teal-300',
      link: '/dashboard/support',
      urgent: (stats?.openTickets ?? 0) > 0,
    },
    {
      title: t('card_pending_publications'),
      value: stats?.pendingPublications ?? 0,
      icon: '📝',
      color: 'border-orange-500/30 bg-orange-500/10',
      textColor: 'text-orange-400',
      link: '/admin/publications',
      urgent: (stats?.pendingPublications ?? 0) > 0,
    },
    {
      title: t('card_pending_ads'),
      value: stats?.pendingAds ?? 0,
      icon: '📢',
      color: 'border-indigo-500/30 bg-indigo-500/10',
      textColor: 'text-indigo-300',
      link: '/admin/ads',
      urgent: (stats?.pendingAds ?? 0) > 0,
    },
    {
      title: t('card_pending_reports'),
      value: stats?.pendingReports ?? 0,
      icon: '🔎',
      color: 'border-rose-500/30 bg-rose-500/10',
      textColor: 'text-rose-400',
      link: '/admin/moderation',
      urgent: (stats?.pendingReports ?? 0) > 0,
    },
    {
      title: t('card_pending_withdrawals'),
      value: stats?.pendingWithdrawals ?? 0,
      icon: '💸',
      color: 'border-emerald-500/30 bg-emerald-500/10',
      textColor: 'text-emerald-400',
      link: '/admin/withdrawals',
      urgent: (stats?.pendingWithdrawals ?? 0) > 0,
    },
  ]

  const allActions: QuickAction[] = [
    { key: 'my_tasks', icon: '📋', href: '/admin/tasks', badge: stats?.myOpenTasks },
    { key: 'pending_queue', icon: '⏳', href: '/dashboard/admin/pending', perm: 'canViewVerification', badge: (stats?.pendingDoctors ?? 0) + (stats?.pendingFacilities ?? 0) },
    { key: 'verification_v2', icon: '🔐', href: '/admin/verification-v2', perm: 'canViewVerification' },
    { key: 'doctors_dir', icon: '👨‍⚕️', href: '/admin/doctors', perm: 'canViewVerification' },
    { key: 'facilities_dir', icon: '🏥', href: '/admin/facilities', perm: 'canViewVerification' },
    { key: 'publications', icon: '📝', href: '/admin/publications', perm: 'canModerateContent', badge: stats?.pendingPublications },
    { key: 'paid_ads', icon: '📢', href: '/admin/ads', perm: 'canModerateContent', badge: stats?.pendingAds },
    { key: 'moderation', icon: '🔎', href: '/admin/moderation', perm: 'canModerateContent', badge: stats?.pendingReports },
    { key: 'support_tickets', icon: '🎫', href: '/dashboard/support', perm: 'canManageSupport', badge: stats?.openTickets },
    { key: 'withdrawals', icon: '💸', href: '/admin/withdrawals', perm: 'canManageWithdrawals', badge: stats?.pendingWithdrawals },
    { key: 'patient_refunds', icon: '↩️', href: '/admin/patient-refunds', perm: 'canManageWithdrawals', badge: stats?.pendingRefunds },
    { key: 'verification_stats', icon: '📊', href: '/admin/verification-stats', perm: 'canViewVerification' },
    { key: 'fraud_events', icon: '🚨', href: '/admin/fraud-events', perm: 'canViewVerification' },
    { key: 'suspicious_docs', icon: '🔬', href: '/admin/suspicious-documents', perm: 'canViewVerification', badge: stats?.suspiciousDocs },
    { key: 'intelligence', icon: '🔭', href: '/admin/intelligence', perm: 'canViewVerification' },
    { key: 'platform_stats', icon: '📈', href: '/admin/stats', perm: 'canViewAnalytics' },
  ]

  const actions = allActions.filter((a) => can(a.perm))

  return (
    <div className="min-h-screen bg-slate-950" dir={dir}>
      <Navbar locale={locale} />
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-10 space-y-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-3xl font-bold text-white">{t('title')}</h1>
            <p className="text-slate-400 mt-1 text-sm">
              {t('welcome', {
                name: session?.user?.piUsername
                  ? \`@\${session.user.piUsername}\`
                  : session?.user?.email ?? '',
              })}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="px-3 py-1.5 rounded-xl text-xs font-medium bg-emerald-500/15 border border-emerald-500/30 text-emerald-300">
              {isOwner
                ? t('owner_full_access')
                : t('granted_perms_count', { count: permissions.length })}
            </span>
            {isOwner && (
              <Link
                href="/owner"
                className="px-3.5 py-1.5 rounded-xl text-xs font-medium bg-amber-500/15 border border-amber-500/30 text-amber-300 hover:bg-amber-500/25"
              >
                👑 {t('back_to_owner')}
              </Link>
            )}
          </div>
        </div>

        {(stats?.myOpenTasks ?? 0) > 0 && (
          <Link
            href="/admin/tasks"
            className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-2xl bg-sky-500/10 border border-sky-500/30 hover:bg-sky-500/15 transition-all"
          >
            <div className="flex items-center gap-3">
              <span className="text-2xl">📋</span>
              <div>
                <p className="text-white font-semibold text-sm">
                  {t('tasks_banner_title', { count: stats?.myOpenTasks ?? 0 })}
                </p>
                <p className="text-sky-200/80 text-xs">{t('tasks_banner_desc')}</p>
              </div>
            </div>
            <span className="px-3 py-1.5 rounded-xl bg-sky-500/20 text-sky-200 text-xs font-medium">
              {t('open_tasks_btn')} →
            </span>
          </Link>
        )}

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          {cards.map((card) => (
            <Link
              key={card.title}
              href={card.link}
              className={\`relative p-5 rounded-2xl border \${card.color} hover:scale-[1.02] transition-all\`}
            >
              {card.urgent && (
                <span className="absolute top-2.5 left-2.5 w-2.5 h-2.5 bg-red-500 rounded-full animate-pulse" />
              )}
              <div className="text-2xl mb-2">{card.icon}</div>
              <p className={\`text-2xl font-bold \${card.textColor}\`}>{card.value}</p>
              <p className="text-slate-300 text-xs mt-1">{card.title}</p>
            </Link>
          ))}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <Link
            href="/admin/doctors"
            className="p-3.5 rounded-xl bg-white/[0.03] border border-white/[0.08] hover:bg-white/[0.06] flex items-center justify-between"
          >
            <span className="text-slate-400">{t('stat_total_doctors')}</span>
            <strong className="text-emerald-400 text-sm">{stats?.totalDoctors ?? 0}</strong>
          </Link>
          <Link
            href="/admin/facilities"
            className="p-3.5 rounded-xl bg-white/[0.03] border border-white/[0.08] hover:bg-white/[0.06] flex items-center justify-between"
          >
            <span className="text-slate-400">{t('stat_total_facilities')}</span>
            <strong className="text-blue-400 text-sm">{stats?.totalFacilities ?? 0}</strong>
          </Link>
          <Link
            href="/admin/stats"
            className="p-3.5 rounded-xl bg-white/[0.03] border border-white/[0.08] hover:bg-white/[0.06] flex items-center justify-between"
          >
            <span className="text-slate-400">{t('stat_total_users')}</span>
            <strong className="text-white text-sm">{stats?.totalUsers ?? 0}</strong>
          </Link>
          <Link
            href="/admin/stats"
            className="p-3.5 rounded-xl bg-white/[0.03] border border-white/[0.08] hover:bg-white/[0.06] flex items-center justify-between"
          >
            <span className="text-slate-400">{t('stat_total_appointments')}</span>
            <strong className="text-purple-400 text-sm">{stats?.totalAppointments ?? 0}</strong>
          </Link>
        </div>

        <div className="bg-white/[0.03] border border-white/[0.08] rounded-2xl p-6">
          <h2 className="text-lg font-bold text-white mb-4">{t('quick_actions')}</h2>
          {actions.length === 0 ? (
            <p className="text-slate-400 text-sm">{t('no_permissions_hint')}</p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {actions.map((action) => (
                <Link
                  key={action.key}
                  href={action.href}
                  className="flex items-center justify-between gap-3 p-4 bg-white/5 hover:bg-white/10 border border-white/10 rounded-xl transition-all"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="text-2xl shrink-0">{action.icon}</span>
                    <span className="text-sm text-slate-200 truncate">
                      {t(\`action_\${action.key}\`)}
                    </span>
                  </div>
                  {(action.badge ?? 0) > 0 && (
                    <span className="px-2 py-0.5 rounded-full text-xs font-bold bg-amber-500/20 text-amber-300 border border-amber-500/30 shrink-0">
                      {action.badge}
                    </span>
                  )}
                </Link>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
`,
)

// ============================================================================
// 10. PAGE: /admin/publications — Localize with useAppLocale + back link
// ============================================================================
replaceExact(
  'src/app/admin/publications/page.tsx',
  (s) => s.includes('useAppLocale'),
  `import { useRouter } from 'next/navigation'
import Navbar from '@/components/common/Navbar'`,
  `import { useRouter } from 'next/navigation'
import Link from 'next/link'
import Navbar from '@/components/common/Navbar'
import { useAppLocale } from '@/hooks/useAppLocale'`,
)

replaceExact(
  'src/app/admin/publications/page.tsx',
  (s) => s.includes('const { locale, dir } = useAppLocale()'),
  `  const router = useRouter()
  const [pubs, setPubs] = useState<PendingPub[]>([])`,
  `  const router = useRouter()
  const { locale, dir } = useAppLocale()
  const [pubs, setPubs] = useState<PendingPub[]>([])`,
)

replaceExact(
  'src/app/admin/publications/page.tsx',
  (s) => s.includes('<div className="min-h-screen bg-slate-950" dir={dir}>'),
  `  return (
    <div className="min-h-screen bg-slate-950" dir="rtl">
      <Navbar locale="ar" />`,
  `  return (
    <div className="min-h-screen bg-slate-950" dir={dir}>
      <Navbar locale={locale} />`,
)

replaceExact(
  'src/app/admin/publications/page.tsx',
  (s) => s.includes('href="/admin"'),
  `        <div className="mb-8">
          <h1 className="text-2xl font-bold text-white">مراجعة المنشورات 📝</h1>`,
  `        <div className="mb-8">
          <Link href="/admin" className="text-slate-400 hover:text-white text-sm mb-2 inline-block">
            ← لوحة الإدارة
          </Link>
          <h1 className="text-2xl font-bold text-white">مراجعة المنشورات 📝</h1>`,
)

// ============================================================================
// 11. PAGE: /admin/stats — Localize with useAppLocale + live queues
// ============================================================================
replaceExact(
  'src/app/admin/stats/page.tsx',
  (s) => s.includes('useAppLocale'),
  `import Link from 'next/link'
import Navbar from '@/components/common/Navbar'`,
  `import Link from 'next/link'
import Navbar from '@/components/common/Navbar'
import { useAppLocale } from '@/hooks/useAppLocale'`,
)

replaceExact(
  'src/app/admin/stats/page.tsx',
  (s) => s.includes('const { locale, dir } = useAppLocale()'),
  `  const router = useRouter()
  const [stats, setStats] = useState<Stats | null>(null)`,
  `  const router = useRouter()
  const { locale, dir } = useAppLocale()
  const [stats, setStats] = useState<Stats | null>(null)`,
)

replaceExact(
  'src/app/admin/stats/page.tsx',
  (s) => s.includes('<div className="min-h-screen bg-slate-950" dir={dir}>'),
  `  return (
    <div className="min-h-screen bg-slate-950" dir="rtl">
      <Navbar locale="ar" />`,
  `  return (
    <div className="min-h-screen bg-slate-950" dir={dir}>
      <Navbar locale={locale} />`,
)

// ============================================================================
// 12. Remaining Admin pages: useAppLocale (dir={dir} + Navbar locale={locale})
// ============================================================================
replaceExact(
  'src/app/admin/facilities/[id]/verify/page.tsx',
  (s) => s.includes('useAppLocale'),
  `import Link from 'next/link'
import Navbar from '@/components/common/Navbar'`,
  `import Link from 'next/link'
import Navbar from '@/components/common/Navbar'
import { useAppLocale } from '@/hooks/useAppLocale'`,
)

replaceExact(
  'src/app/admin/facilities/[id]/verify/page.tsx',
  (s) => s.includes('const { locale, dir } = useAppLocale()'),
  `  const facilityId = params.id as string

  const [facility, setFacility] = useState<FacilityDetail | null>(null)`,
  `  const facilityId = params.id as string
  const { locale, dir } = useAppLocale()

  const [facility, setFacility] = useState<FacilityDetail | null>(null)`,
)

replaceExact(
  'src/app/admin/facilities/[id]/verify/page.tsx',
  (s) => s.includes('<div className="min-h-screen bg-background flex items-center justify-center" dir={dir}>'),
  `  if (done) return (
    <div className="min-h-screen bg-background flex items-center justify-center" dir="rtl">`,
  `  if (done) return (
    <div className="min-h-screen bg-background flex items-center justify-center" dir={dir}>`,
)

replaceExact(
  'src/app/admin/facilities/[id]/verify/page.tsx',
  (s) => s.includes('<div className="min-h-screen bg-background" dir={dir}>'),
  `  return (
    <div className="min-h-screen bg-background" dir="rtl">
      <Navbar locale="ar" />`,
  `  return (
    <div className="min-h-screen bg-background" dir={dir}>
      <Navbar locale={locale} />`,
)

replaceExact(
  'src/app/admin/verification/[id]/page.tsx',
  (s) => s.includes('useAppLocale'),
  `import Navbar from '@/components/common/Navbar'
import Link from 'next/link'`,
  `import Navbar from '@/components/common/Navbar'
import Link from 'next/link'
import { useAppLocale } from '@/hooks/useAppLocale'`,
)

replaceExact(
  'src/app/admin/verification/[id]/page.tsx',
  (s) => s.includes('const { locale, dir } = useAppLocale()'),
  `  const id     = params.id as string

  const [data,      setData]      = useState<any>(null)`,
  `  const id     = params.id as string
  const { locale, dir } = useAppLocale()

  const [data,      setData]      = useState<any>(null)`,
)

replaceExact(
  'src/app/admin/verification/[id]/page.tsx',
  (s) => s.includes('  if (done) return (\n    <div className="min-h-screen bg-slate-950" dir={dir}>'),
  `  if (done) return (
    <div className="min-h-screen bg-slate-950" dir="rtl">
      <Navbar locale="ar" />`,
  `  if (done) return (
    <div className="min-h-screen bg-slate-950" dir={dir}>
      <Navbar locale={locale} />`,
)

replaceExact(
  'src/app/admin/verification/[id]/page.tsx',
  (s) => s.includes('  return (\n    <div className="min-h-screen bg-slate-950" dir={dir}>'),
  `  return (
    <div className="min-h-screen bg-slate-950" dir="rtl">
      <Navbar locale="ar" />`,
  `  return (
    <div className="min-h-screen bg-slate-950" dir={dir}>
      <Navbar locale={locale} />`,
)

replaceExact(
  'src/app/admin/settings/page.tsx',
  (s) => s.includes('useAppLocale'),
  `import Navbar from '@/components/common/Navbar'
import Link from 'next/link'`,
  `import Navbar from '@/components/common/Navbar'
import Link from 'next/link'
import { useAppLocale } from '@/hooks/useAppLocale'`,
)

replaceExact(
  'src/app/admin/settings/page.tsx',
  (s) => s.includes('const { locale, dir } = useAppLocale()'),
  `  const router    = useRouter()
  const [config,  setConfig]  = useState<Record<string, string>>({})`,
  `  const router    = useRouter()
  const { locale, dir } = useAppLocale()
  const [config,  setConfig]  = useState<Record<string, string>>({})`,
)

replaceExact(
  'src/app/admin/settings/page.tsx',
  (s) => s.includes('<div className="min-h-screen bg-slate-950" dir={dir}>'),
  `  return (
    <div className="min-h-screen bg-slate-950" dir="rtl">
      <Navbar locale="ar" />`,
  `  return (
    <div className="min-h-screen bg-slate-950" dir={dir}>
      <Navbar locale={locale} />`,
)

replaceExact(
  'src/app/admin/intelligence/page.tsx',
  (s) => s.includes('useAppLocale'),
  `import Navbar          from '@/components/common/Navbar'
import Link            from 'next/link'`,
  `import Navbar          from '@/components/common/Navbar'
import Link            from 'next/link'
import { useAppLocale } from '@/hooks/useAppLocale'`,
)

replaceExact(
  'src/app/admin/intelligence/page.tsx',
  (s) => s.includes('const { locale, dir } = useAppLocale()'),
  `  const router = useRouter()

  const [view,    setView]    = useState<View>('overview')`,
  `  const router = useRouter()
  const { locale, dir } = useAppLocale()

  const [view,    setView]    = useState<View>('overview')`,
)

replaceExact(
  'src/app/admin/intelligence/page.tsx',
  (s) => s.includes('dir={dir}'),
  `  return (
    <div className="min-h-screen" style={{ background: '#080c14' }} dir="rtl">
      <Navbar locale="ar" />`,
  `  return (
    <div className="min-h-screen" style={{ background: '#080c14' }} dir={dir}>
      <Navbar locale={locale} />`,
)

// ============================================================================
// 13. Navigation & Routing Alignment (preserves all breadcrumbs/routes tests)
// ============================================================================
writeIfChanged(
  'src/app/dashboard/admin/page.tsx',
`import { redirect } from 'next/navigation'

export default function AdminDashboardRoot() {
  redirect('/admin')
}
`,
)

replaceExact(
  'src/app/dashboard/page.tsx',
  (s) => s.includes("case Role.ADMIN:\n        router.replace('/admin')"),
  `      case Role.ADMIN:
        router.replace('/dashboard/admin/verification')
        break`,
  `      case Role.ADMIN:
        router.replace('/admin')
        break`,
)

replaceExact(
  'src/components/common/Navbar.tsx',
  (s) => s.includes("case Role.ADMIN:    return '/admin'"),
  `    case Role.ADMIN:    return '/dashboard/admin/verification'`,
  `    case Role.ADMIN:    return '/admin'`,
)

replaceExact(
  'src/components/common/Navbar.tsx',
  (s) => s.includes("href: '/admin/tasks'"),
  `  if (role === Role.ADMIN || role === Role.OWNER) {
    return [
      { href: '/',                         label: t('nav.home') },
      { href: getDashboardLink(role),     label: role === Role.OWNER ? t('nav.owner_panel') : t('nav.dashboard') },
      { href: '/dashboard/client/appointments', label: t('nav.my_care') },
      { href: '/consult-now',             label: t('nav.instant_consult') },
      { href: '/doctors',                 label: t('nav.doctors') },
      { href: '/dashboard/admin/pending', label: t('nav.pending') },
      { href: '/admin/verification-v2',   label: t('nav.verification_v2') },
      { href: '/publications',            label: t('nav.publications') },
      { href: '/dashboard/support',       label: t('nav.support') },
    ]
  }`,
  `  if (role === Role.ADMIN || role === Role.OWNER) {
    return [
      { href: '/',                              label: t('nav.home') },
      { href: getDashboardLink(role),          label: role === Role.OWNER ? t('nav.owner_panel') : t('nav.dashboard') },
      ...(role === Role.ADMIN ? [{ href: '/admin/tasks', label: t('nav.admin_tasks') }] : []),
      { href: role === Role.OWNER ? '/owner/ads' : '/admin/ads', label: t('nav.admin_ads') },
      { href: '/dashboard/admin/pending',      label: t('nav.pending') },
      { href: '/admin/verification-v2',        label: t('nav.verification_v2') },
      { href: '/admin/moderation',             label: t('nav.moderation') },
      { href: '/dashboard/support',            label: t('nav.support') },
      { href: '/dashboard/client/appointments', label: t('nav.my_care') },
    ]
  }`,
)

replaceExact(
  'src/lib/navigation/breadcrumbs.ts',
  (s) => s.includes("tasks: { ar: 'مهامي', en: 'My tasks' }"),
  `  ads: { ar: 'الإعلانات', en: 'Ads' },`,
  `  ads: { ar: 'الإعلانات', en: 'Ads' },
  tasks: { ar: 'مهامي', en: 'My tasks' },`,
)

replaceExact(
  'src/lib/notifications/routes.ts',
  (s) => s.includes("if (type === 'PAID_AD_PENDING_REVIEW') {\n    return role === 'OWNER' ? '/owner/ads' : '/admin/ads'"),
  `  if (
    type === 'DOCTOR_PENDING_REVIEW' ||
    type === 'VERIFICATION_RISK_ALERT' ||
    type === 'PUBLICATION_PENDING_REVIEW' ||
    type === 'PAID_AD_PENDING_REVIEW'
  ) {
    return adminVerificationPath(role)
  }`,
  `  if (type === 'PAID_AD_PENDING_REVIEW') {
    return role === 'OWNER' ? '/owner/ads' : '/admin/ads'
  }

  if (type === 'PUBLICATION_PENDING_REVIEW') {
    return '/admin/publications'
  }

  if (
    type === 'DOCTOR_PENDING_REVIEW' ||
    type === 'FACILITY_PENDING_REVIEW' ||
    type === 'VERIFICATION_RISK_ALERT'
  ) {
    return adminVerificationPath(role)
  }`,
)

replaceExact(
  'src/lib/notifications/routes.ts',
  (s) => s.includes("if (type === 'TASK_ASSIGNED') {\n    return '/admin/tasks'"),
  `  if (type === 'ADMIN_ASSIGNED' || type === 'PERMISSIONS_UPDATED') {
    return role === 'OWNER' ? '/owner' : '/dashboard/admin/verification'
  }

  if (type === 'TASK_ASSIGNED') {
    return '/dashboard/admin/pending'
  }`,
  `  if (type === 'ADMIN_ASSIGNED' || type === 'PERMISSIONS_UPDATED') {
    return role === 'OWNER' ? '/owner' : '/admin'
  }

  if (type === 'TASK_ASSIGNED') {
    return '/admin/tasks'
  }`,
)

// ============================================================================
// 14. Translations (8 Locales: ar, en, fr, es, de, tr, ru, zh)
// ============================================================================
const LOCALE_UPDATES = {
  ar: {
    nav: {
      admin_tasks: '📋 مهامي',
      admin_ads: '📢 الإعلانات',
      moderation: '🔎 الإشراف',
    },
    adminPanel: {
      hub: {
        title: 'لوحة تحكم الإدارة',
        welcome: 'مرحباً {name}',
        owner_full_access: 'صلاحيات المالك الكاملة',
        granted_perms_count: '{count} صلاحية فعّالة',
        back_to_owner: 'لوحة المالك',
        tasks_banner_title: 'لديك {count} مهمة مفتوحة مسندة إليك',
        tasks_banner_desc: 'راجع المهام المسندة من المالك وحدّث حالتها عند البدء أو الإكمال.',
        open_tasks_btn: 'عرض المهام',
        card_pending_doctors: 'أطباء بانتظار الموافقة',
        card_pending_facilities: 'منشآت بانتظار الموافقة',
        card_my_tasks: 'مهامي المفتوحة',
        card_open_tickets: 'تذاكر دعم مفتوحة',
        card_pending_publications: 'منشورات للمراجعة',
        card_pending_ads: 'إعلانات للمراجعة',
        card_pending_reports: 'بلاغات معلقة',
        card_pending_withdrawals: 'طلبات سحب معلقة',
        stat_total_doctors: 'إجمالي الأطباء',
        stat_total_facilities: 'إجمالي المنشآت',
        stat_total_users: 'إجمالي المستخدمين',
        stat_total_appointments: 'إجمالي المواعيد',
        quick_actions: 'أدوات الإدارة والصلاحيات',
        no_permissions_hint: 'لا توجد صلاحيات إضافية ممنوحة لهذا الحساب حالياً — تواصل مع المالك.',
        action_my_tasks: 'مهامي المسندة',
        action_pending_queue: 'الطلبات المعلقة (أطباء ومنشآت)',
        action_verification_v2: 'التحقق المتقدم (v2)',
        action_doctors_dir: 'سجل الأطباء',
        action_facilities_dir: 'سجل المنشآت',
        action_publications: 'مراجعة المنشورات',
        action_paid_ads: 'مراجعة الإعلانات المدفوعة',
        action_moderation: 'مراقبة المحتوى والبلاغات',
        action_support_tickets: 'تذاكر الدعم الفني',
        action_withdrawals: 'سحوبات الأطباء',
        action_patient_refunds: 'استردادات المرضى',
        action_verification_stats: 'إحصائيات التحقق',
        action_fraud_events: 'أحداث الاحتيال',
        action_suspicious_docs: 'المستندات المشبوهة',
        action_intelligence: 'استخبارات المخاطر',
        action_platform_stats: 'إحصائيات المنصة',
      },
      tasks: {
        back_to_admin: 'لوحة الإدارة',
        title: 'مهامي المسندة',
        subtitle: 'المهام المسندة إليك من المالك ومراحل تنفيذها',
        filter_all: 'الكل',
        filter_open: 'مفتوحة',
        filter_in_progress: 'قيد التنفيذ',
        filter_completed: 'مكتملة',
        empty: 'لا توجد مهام مطابقة حالياً',
        priority_urgent: 'عاجل',
        priority_high: 'مرتفعة',
        priority_medium: 'متوسطة',
        priority_low: 'منخفضة',
        status_open: 'جديدة',
        status_in_progress: 'قيد التنفيذ',
        status_completed: 'مكتملة',
        status_cancelled: 'ملغاة',
        assigned_at: 'تاريخ الإسناد',
        due_at: 'الموعد النهائي',
        assigned_by: 'أسندت بواسطة',
        start_btn: 'بدء التنفيذ',
        complete_btn: 'إكمال المهمة',
        notes_placeholder: 'أضف ملاحظات التنفيذ أو النتيجة (اختياري)...',
        update_success: '✅ تم تحديث حالة المهمة',
        update_error: '❌ تعذّر تحديث المهمة',
      },
      ads: {
        back_to_admin: 'لوحة الإدارة',
        title: 'مراجعة الإعلانات المدفوعة',
        subtitle: 'اعتماد الإعلانات المدفوعة أو إيقافها أو رفضها',
        owner_pricing_link: '⚙️ أسعار الإعلانات (المالك)',
        status_pending_review: 'قيد المراجعة',
        status_active: 'نشط',
        status_paused: 'موقوف',
        status_rejected: 'مرفوض',
        status_pending_payment: 'بانتظار الدفع',
        status_expired: 'منتهي',
        status_all: 'الكل',
        paid: 'مدفوع',
        approve: 'موافقة ونشر',
        reject: 'رفض',
        pause: 'إيقاف مؤقت',
        reject_placeholder: 'اكتب سبب رفض الإعلان...',
        confirm_reject: 'تأكيد الرفض',
        cancel: 'إلغاء',
        empty: 'لا توجد إعلانات في هذا القسم',
        load_error: 'تعذّر تحميل الإعلانات أو لا تملك صلاحية الإشراف',
        action_error: 'تعذّر تنفيذ الإجراء',
        action_approve_done: '✅ تم اعتماد الإعلان ونشره',
        action_reject_done: '✅ تم رفض الإعلان',
        action_pause_done: '✅ تم إيقاف الإعلان مؤقتاً',
      },
      doctors: {
        back_to_admin: 'لوحة الإدارة',
        title: 'سجل وطلبات الأطباء',
        count_label: '{count} طبيب مطابق',
        search_placeholder: 'بحث بالاسم، التخصص، الرخصة، البريد...',
        filter_pending_all: 'المعلقة والمراجعة',
        filter_documents_review: 'مراجعة المستندات',
        filter_approved: 'المعتمدون',
        filter_rejected: 'المرفوضون',
        filter_all: 'الكل',
        status_pending: 'معلق',
        status_documents_review: 'مراجعة المستندات',
        status_approved: 'معتمد',
        status_rejected: 'مرفوض',
        license_expired: 'رخصة منتهية',
        license_expiring_soon: 'رخصة تنتهي قريباً',
        review_docs: 'المستندات',
        approve: 'موافقة',
        reject: 'رفض',
        reject_placeholder: 'اكتب سبب الرفض...',
        confirm_reject: 'تأكيد الرفض',
        cancel: 'إلغاء',
        empty: 'لا يوجد أطباء مطابقون للبحث الحالي',
        approved_msg: '✅ تمت الموافقة على الطبيب',
        rejected_msg: '✅ تم رفض الطلب',
        action_error: '❌ تعذّر تنفيذ الإجراء',
      },
      facilities: {
        back_to_admin: 'لوحة الإدارة',
        title: 'سجل وطلبات المنشآت الصحية',
        count_label: '{count} منشأة مطابقة',
        search_placeholder: 'بحث بالاسم، المدينة، الرخصة، البريد...',
        filter_pending_all: 'المعلقة والمراجعة',
        filter_approved: 'المعتمدة',
        filter_rejected: 'المرفوضة',
        filter_all: 'الكل',
        status_pending: 'معلقة',
        status_documents_review: 'مراجعة المستندات',
        status_approved: 'معتمدة',
        status_rejected: 'مرفوضة',
        license_expired: 'رخصة منتهية',
        license_expiring_soon: 'رخصة تنتهي قريباً',
        review_docs: 'مراجعة المستندات',
        approve: 'موافقة',
        reject: 'رفض',
        reject_placeholder: 'اكتب سبب الرفض...',
        confirm_reject: 'تأكيد الرفض',
        cancel: 'إلغاء',
        empty: 'لا توجد منشآت مطابقة للبحث الحالي',
        approved_msg: '✅ تمت الموافقة على المنشأة',
        rejected_msg: '✅ تم رفض طلب المنشأة',
        action_error: '❌ تعذّر تنفيذ الإجراء',
      },
    },
  },
  en: {
    nav: {
      admin_tasks: '📋 My Tasks',
      admin_ads: '📢 Paid Ads',
      moderation: '🔎 Moderation',
    },
    adminPanel: {
      hub: {
        title: 'Admin Control Center',
        welcome: 'Welcome, {name}',
        owner_full_access: 'Full Owner Access',
        granted_perms_count: '{count} active permissions',
        back_to_owner: 'Owner Panel',
        tasks_banner_title: 'You have {count} open assigned tasks',
        tasks_banner_desc: 'Review tasks assigned by the Owner and update their status.',
        open_tasks_btn: 'View Tasks',
        card_pending_doctors: 'Doctors Pending Approval',
        card_pending_facilities: 'Facilities Pending Approval',
        card_my_tasks: 'My Open Tasks',
        card_open_tickets: 'Open Support Tickets',
        card_pending_publications: 'Pending Publications',
        card_pending_ads: 'Pending Paid Ads',
        card_pending_reports: 'Pending Reports',
        card_pending_withdrawals: 'Pending Withdrawals',
        stat_total_doctors: 'Total Doctors',
        stat_total_facilities: 'Total Facilities',
        stat_total_users: 'Total Users',
        stat_total_appointments: 'Total Appointments',
        quick_actions: 'Admin Tools & Permissions',
        no_permissions_hint: 'No additional admin permissions have been granted yet — contact the Owner.',
        action_my_tasks: 'My Assigned Tasks',
        action_pending_queue: 'Pending Requests (Doctors & Facilities)',
        action_verification_v2: 'Advanced Verification (v2)',
        action_doctors_dir: 'Doctors Directory',
        action_facilities_dir: 'Facilities Directory',
        action_publications: 'Publications Review',
        action_paid_ads: 'Paid Ads Moderation',
        action_moderation: 'Content Moderation & Reports',
        action_support_tickets: 'Support Tickets',
        action_withdrawals: 'Doctor Withdrawals',
        action_patient_refunds: 'Patient Refunds',
        action_verification_stats: 'Verification Stats',
        action_fraud_events: 'Fraud Events',
        action_suspicious_docs: 'Suspicious Documents',
        action_intelligence: 'Risk Intelligence',
        action_platform_stats: 'Platform Statistics',
      },
      tasks: {
        back_to_admin: 'Admin Hub',
        title: 'My Assigned Tasks',
        subtitle: 'Tasks assigned to you by the Owner and their progress',
        filter_all: 'All',
        filter_open: 'Open',
        filter_in_progress: 'In Progress',
        filter_completed: 'Completed',
        empty: 'No matching tasks found',
        priority_urgent: 'Urgent',
        priority_high: 'High',
        priority_medium: 'Medium',
        priority_low: 'Low',
        status_open: 'Open',
        status_in_progress: 'In Progress',
        status_completed: 'Completed',
        status_cancelled: 'Cancelled',
        assigned_at: 'Assigned on',
        due_at: 'Due date',
        assigned_by: 'Assigned by',
        start_btn: 'Start Task',
        complete_btn: 'Mark Complete',
        notes_placeholder: 'Add progress or resolution notes (optional)...',
        update_success: '✅ Task status updated',
        update_error: '❌ Could not update task',
      },
      ads: {
        back_to_admin: 'Admin Hub',
        title: 'Paid Ads Moderation',
        subtitle: 'Approve, pause, or reject paid advertisement requests',
        owner_pricing_link: '⚙️ Ad Pricing (Owner)',
        status_pending_review: 'Pending Review',
        status_active: 'Active',
        status_paused: 'Paused',
        status_rejected: 'Rejected',
        status_pending_payment: 'Awaiting Payment',
        status_expired: 'Expired',
        status_all: 'All',
        paid: 'Paid',
        approve: 'Approve & Publish',
        reject: 'Reject',
        pause: 'Pause',
        reject_placeholder: 'Enter rejection reason...',
        confirm_reject: 'Confirm Rejection',
        cancel: 'Cancel',
        empty: 'No advertisements in this tab',
        load_error: 'Could not load ads or missing moderation permission',
        action_error: 'Action failed',
        action_approve_done: '✅ Ad approved and published',
        action_reject_done: '✅ Ad rejected',
        action_pause_done: '✅ Ad paused',
      },
      doctors: {
        back_to_admin: 'Admin Hub',
        title: 'Doctors Directory & Requests',
        count_label: '{count} matching doctors',
        search_placeholder: 'Search name, specialty, license, email...',
        filter_pending_all: 'Pending & Review',
        filter_documents_review: 'Documents Review',
        filter_approved: 'Approved',
        filter_rejected: 'Rejected',
        filter_all: 'All',
        status_pending: 'Pending',
        status_documents_review: 'Documents Review',
        status_approved: 'Approved',
        status_rejected: 'Rejected',
        license_expired: 'License Expired',
        license_expiring_soon: 'Expiring Soon',
        review_docs: 'Documents',
        approve: 'Approve',
        reject: 'Reject',
        reject_placeholder: 'Enter rejection reason...',
        confirm_reject: 'Confirm Rejection',
        cancel: 'Cancel',
        empty: 'No matching doctors found',
        approved_msg: '✅ Doctor approved',
        rejected_msg: '✅ Doctor request rejected',
        action_error: '❌ Action failed',
      },
      facilities: {
        back_to_admin: 'Admin Hub',
        title: 'Facilities Directory & Requests',
        count_label: '{count} matching facilities',
        search_placeholder: 'Search name, city, license, email...',
        filter_pending_all: 'Pending & Review',
        filter_approved: 'Approved',
        filter_rejected: 'Rejected',
        filter_all: 'All',
        status_pending: 'Pending',
        status_documents_review: 'Documents Review',
        status_approved: 'Approved',
        status_rejected: 'Rejected',
        license_expired: 'License Expired',
        license_expiring_soon: 'Expiring Soon',
        review_docs: 'Review Docs',
        approve: 'Approve',
        reject: 'Reject',
        reject_placeholder: 'Enter rejection reason...',
        confirm_reject: 'Confirm Rejection',
        cancel: 'Cancel',
        empty: 'No matching facilities found',
        approved_msg: '✅ Facility approved',
        rejected_msg: '✅ Facility request rejected',
        action_error: '❌ Action failed',
      },
    },
  },
  fr: {
    nav: {
      admin_tasks: '📋 Mes tâches',
      admin_ads: '📢 Publicités',
      moderation: '🔎 Modération',
    },
    adminPanel: {
      hub: {
        title: 'Centre de contrôle Admin',
        welcome: 'Bienvenue, {name}',
        owner_full_access: 'Accès complet Propriétaire',
        granted_perms_count: '{count} permissions actives',
        back_to_owner: 'Espace Propriétaire',
        tasks_banner_title: 'Vous avez {count} tâches ouvertes assignées',
        tasks_banner_desc: 'Consultez les tâches confiées par le propriétaire et mettez leur statut à jour.',
        open_tasks_btn: 'Voir les tâches',
        card_pending_doctors: 'Médecins en attente',
        card_pending_facilities: 'Établissements en attente',
        card_my_tasks: 'Mes tâches ouvertes',
        card_open_tickets: 'Tickets support ouverts',
        card_pending_publications: 'Publications en attente',
        card_pending_ads: 'Publicités à valider',
        card_pending_reports: 'Signalements en attente',
        card_pending_withdrawals: 'Retraits en attente',
        stat_total_doctors: 'Total médecins',
        stat_total_facilities: 'Total établissements',
        stat_total_users: 'Total utilisateurs',
        stat_total_appointments: 'Total rendez-vous',
        quick_actions: 'Outils Admin et permissions',
        no_permissions_hint: 'Aucune permission supplémentaire accordée pour le moment — contactez le propriétaire.',
        action_my_tasks: 'Mes tâches assignées',
        action_pending_queue: 'Demandes en attente',
        action_verification_v2: 'Vérification avancée (v2)',
        action_doctors_dir: 'Annuaire des médecins',
        action_facilities_dir: 'Annuaire des établissements',
        action_publications: 'Validation des publications',
        action_paid_ads: 'Modération des publicités',
        action_moderation: 'Modération et signalements',
        action_support_tickets: 'Tickets de support',
        action_withdrawals: 'Retraits médecins',
        action_patient_refunds: 'Remboursements patients',
        action_verification_stats: 'Stats de vérification',
        action_fraud_events: 'Événements de fraude',
        action_suspicious_docs: 'Documents suspects',
        action_intelligence: 'Intelligence des risques',
        action_platform_stats: 'Statistiques plateforme',
      },
      tasks: {
        back_to_admin: 'Espace Admin',
        title: 'Mes tâches assignées',
        subtitle: 'Tâches confiées par le propriétaire et avancement',
        filter_all: 'Toutes',
        filter_open: 'Ouvertes',
        filter_in_progress: 'En cours',
        filter_completed: 'Terminées',
        empty: 'Aucune tâche correspondante',
        priority_urgent: 'Urgente',
        priority_high: 'Haute',
        priority_medium: 'Moyenne',
        priority_low: 'Basse',
        status_open: 'Ouverte',
        status_in_progress: 'En cours',
        status_completed: 'Terminée',
        status_cancelled: 'Annulée',
        assigned_at: 'Assignée le',
        due_at: 'Échéance',
        assigned_by: 'Assignée par',
        start_btn: 'Démarrer',
        complete_btn: 'Terminer',
        notes_placeholder: 'Ajouter une note de suivi (optionnel)...',
        update_success: '✅ Tâche mise à jour',
        update_error: '❌ Échec de la mise à jour',
      },
      ads: {
        back_to_admin: 'Espace Admin',
        title: 'Modération des publicités',
        subtitle: 'Approuver, suspendre ou rejeter les publicités payées',
        owner_pricing_link: '⚙️ Tarifs (Propriétaire)',
        status_pending_review: 'En révision',
        status_active: 'Active',
        status_paused: 'En pause',
        status_rejected: 'Rejetée',
        status_pending_payment: 'Paiement attendu',
        status_expired: 'Expirée',
        status_all: 'Toutes',
        paid: 'Payée',
        approve: 'Approuver et publier',
        reject: 'Rejeter',
        pause: 'Mettre en pause',
        reject_placeholder: 'Motif du rejet...',
        confirm_reject: 'Confirmer le rejet',
        cancel: 'Annuler',
        empty: 'Aucune publicité dans cet onglet',
        load_error: 'Impossible de charger les publicités',
        action_error: 'Échec de l’action',
        action_approve_done: '✅ Publicité approuvée',
        action_reject_done: '✅ Publicité rejetée',
        action_pause_done: '✅ Publicité mise en pause',
      },
      doctors: {
        back_to_admin: 'Espace Admin',
        title: 'Annuaire et demandes médecins',
        count_label: '{count} médecins',
        search_placeholder: 'Nom, spécialité, licence, e-mail...',
        filter_pending_all: 'En attente',
        filter_documents_review: 'Révision documents',
        filter_approved: 'Approuvés',
        filter_rejected: 'Rejetés',
        filter_all: 'Tous',
        status_pending: 'En attente',
        status_documents_review: 'Révision documents',
        status_approved: 'Approuvé',
        status_rejected: 'Rejeté',
        license_expired: 'Licence expirée',
        license_expiring_soon: 'Expire bientôt',
        review_docs: 'Documents',
        approve: 'Approuver',
        reject: 'Rejeter',
        reject_placeholder: 'Motif du rejet...',
        confirm_reject: 'Confirmer le rejet',
        cancel: 'Annuler',
        empty: 'Aucun médecin trouvé',
        approved_msg: '✅ Médecin approuvé',
        rejected_msg: '✅ Demande rejetée',
        action_error: '❌ Échec de l’action',
      },
      facilities: {
        back_to_admin: 'Espace Admin',
        title: 'Annuaire et demandes établissements',
        count_label: '{count} établissements',
        search_placeholder: 'Nom, ville, licence, e-mail...',
        filter_pending_all: 'En attente',
        filter_approved: 'Approuvés',
        filter_rejected: 'Rejetés',
        filter_all: 'Tous',
        status_pending: 'En attente',
        status_documents_review: 'Révision documents',
        status_approved: 'Approuvé',
        status_rejected: 'Rejeté',
        license_expired: 'Licence expirée',
        license_expiring_soon: 'Expire bientôt',
        review_docs: 'Voir documents',
        approve: 'Approuver',
        reject: 'Rejeter',
        reject_placeholder: 'Motif du rejet...',
        confirm_reject: 'Confirmer le rejet',
        cancel: 'Annuler',
        empty: 'Aucun établissement trouvé',
        approved_msg: '✅ Établissement approuvé',
        rejected_msg: '✅ Demande rejetée',
        action_error: '❌ Échec de l’action',
      },
    },
  },
  es: {
    nav: {
      admin_tasks: '📋 Mis tareas',
      admin_ads: '📢 Anuncios',
      moderation: '🔎 Moderación',
    },
    adminPanel: {
      hub: {
        title: 'Centro de control Admin',
        welcome: 'Bienvenido, {name}',
        owner_full_access: 'Acceso completo de Propietario',
        granted_perms_count: '{count} permisos activos',
        back_to_owner: 'Panel de Propietario',
        tasks_banner_title: 'Tienes {count} tareas abiertas asignadas',
        tasks_banner_desc: 'Revisa las tareas asignadas por el Propietario y actualiza su estado.',
        open_tasks_btn: 'Ver tareas',
        card_pending_doctors: 'Médicos pendientes',
        card_pending_facilities: 'Centros pendientes',
        card_my_tasks: 'Mis tareas abiertas',
        card_open_tickets: 'Tickets abiertos',
        card_pending_publications: 'Publicaciones pendientes',
        card_pending_ads: 'Anuncios por revisar',
        card_pending_reports: 'Reportes pendientes',
        card_pending_withdrawals: 'Retiros pendientes',
        stat_total_doctors: 'Total médicos',
        stat_total_facilities: 'Total centros',
        stat_total_users: 'Total usuarios',
        stat_total_appointments: 'Total citas',
        quick_actions: 'Herramientas y permisos Admin',
        no_permissions_hint: 'No hay permisos adicionales asignados aún — contacta al Propietario.',
        action_my_tasks: 'Mis tareas asignadas',
        action_pending_queue: 'Solicitudes pendientes',
        action_verification_v2: 'Verificación avanzada (v2)',
        action_doctors_dir: 'Directorio de médicos',
        action_facilities_dir: 'Directorio de centros',
        action_publications: 'Revisión de publicaciones',
        action_paid_ads: 'Moderación de anuncios',
        action_moderation: 'Moderación y reportes',
        action_support_tickets: 'Tickets de soporte',
        action_withdrawals: 'Retiros médicos',
        action_patient_refunds: 'Reembolsos a pacientes',
        action_verification_stats: 'Estadísticas de verificación',
        action_fraud_events: 'Eventos de fraude',
        action_suspicious_docs: 'Documentos sospechosos',
        action_intelligence: 'Inteligencia de riesgos',
        action_platform_stats: 'Estadísticas generales',
      },
      tasks: {
        back_to_admin: 'Panel Admin',
        title: 'Mis tareas asignadas',
        subtitle: 'Tareas asignadas por el Propietario y su estado',
        filter_all: 'Todas',
        filter_open: 'Abiertas',
        filter_in_progress: 'En progreso',
        filter_completed: 'Completadas',
        empty: 'No hay tareas coincidentes',
        priority_urgent: 'Urgente',
        priority_high: 'Alta',
        priority_medium: 'Media',
        priority_low: 'Baja',
        status_open: 'Abierta',
        status_in_progress: 'En progreso',
        status_completed: 'Completada',
        status_cancelled: 'Cancelada',
        assigned_at: 'Asignada el',
        due_at: 'Vence',
        assigned_by: 'Asignada por',
        start_btn: 'Iniciar',
        complete_btn: 'Completar',
        notes_placeholder: 'Añade notas de seguimiento (opcional)...',
        update_success: '✅ Tarea actualizada',
        update_error: '❌ No se pudo actualizar la tarea',
      },
      ads: {
        back_to_admin: 'Panel Admin',
        title: 'Moderación de anuncios',
        subtitle: 'Aprobar, pausar o rechazar anuncios pagados',
        owner_pricing_link: '⚙️ Precios (Propietario)',
        status_pending_review: 'En revisión',
        status_active: 'Activo',
        status_paused: 'Pausado',
        status_rejected: 'Rechazado',
        status_pending_payment: 'Pendiente de pago',
        status_expired: 'Expirado',
        status_all: 'Todos',
        paid: 'Pagado',
        approve: 'Aprobar y publicar',
        reject: 'Rechazar',
        pause: 'Pausar',
        reject_placeholder: 'Motivo del rechazo...',
        confirm_reject: 'Confirmar rechazo',
        cancel: 'Cancelar',
        empty: 'No hay anuncios en esta pestaña',
        load_error: 'No se pudieron cargar los anuncios',
        action_error: 'Error al ejecutar la acción',
        action_approve_done: '✅ Anuncio aprobado y publicado',
        action_reject_done: '✅ Anuncio rechazado',
        action_pause_done: '✅ Anuncio pausado',
      },
      doctors: {
        back_to_admin: 'Panel Admin',
        title: 'Directorio y solicitudes médicas',
        count_label: '{count} médicos',
        search_placeholder: 'Buscar nombre, especialidad, licencia...',
        filter_pending_all: 'Pendientes',
        filter_documents_review: 'Revisión documentos',
        filter_approved: 'Aprobados',
        filter_rejected: 'Rechazados',
        filter_all: 'Todos',
        status_pending: 'Pendiente',
        status_documents_review: 'Revisión documentos',
        status_approved: 'Aprobado',
        status_rejected: 'Rechazado',
        license_expired: 'Licencia expirada',
        license_expiring_soon: 'Vence pronto',
        review_docs: 'Documentos',
        approve: 'Aprobar',
        reject: 'Rechazar',
        reject_placeholder: 'Motivo del rechazo...',
        confirm_reject: 'Confirmar rechazo',
        cancel: 'Cancelar',
        empty: 'No se encontraron médicos',
        approved_msg: '✅ Médico aprobado',
        rejected_msg: '✅ Solicitud rechazada',
        action_error: '❌ Error al ejecutar la acción',
      },
      facilities: {
        back_to_admin: 'Panel Admin',
        title: 'Directorio y solicitudes de centros',
        count_label: '{count} centros',
        search_placeholder: 'Buscar nombre, ciudad, licencia...',
        filter_pending_all: 'Pendientes',
        filter_approved: 'Aprobados',
        filter_rejected: 'Rechazados',
        filter_all: 'Todos',
        status_pending: 'Pendiente',
        status_documents_review: 'Revisión documentos',
        status_approved: 'Aprobado',
        status_rejected: 'Rechazado',
        license_expired: 'Licencia expirada',
        license_expiring_soon: 'Vence pronto',
        review_docs: 'Ver documentos',
        approve: 'Aprobar',
        reject: 'Rechazar',
        reject_placeholder: 'Motivo del rechazo...',
        confirm_reject: 'Confirmar rechazo',
        cancel: 'Cancelar',
        empty: 'No se encontraron centros',
        approved_msg: '✅ Centro aprobado',
        rejected_msg: '✅ Solicitud rechazada',
        action_error: '❌ Error al ejecutar la acción',
      },
    },
  },
  de: {
    nav: {
      admin_tasks: '📋 Meine Aufgaben',
      admin_ads: '📢 Anzeigen',
      moderation: '🔎 Moderation',
    },
    adminPanel: {
      hub: {
        title: 'Admin-Kontrollzentrum',
        welcome: 'Willkommen, {name}',
        owner_full_access: 'Voller Eigentümer-Zugriff',
        granted_perms_count: '{count} aktive Berechtigungen',
        back_to_owner: 'Eigentümer-Bereich',
        tasks_banner_title: 'Sie haben {count} offene Aufgaben',
        tasks_banner_desc: 'Prüfen Sie vom Eigentümer zugewiesene Aufgaben und aktualisieren Sie den Status.',
        open_tasks_btn: 'Aufgaben ansehen',
        card_pending_doctors: 'Ausstehende Ärzte',
        card_pending_facilities: 'Ausstehende Einrichtungen',
        card_my_tasks: 'Meine offenen Aufgaben',
        card_open_tickets: 'Offene Support-Tickets',
        card_pending_publications: 'Ausstehende Beiträge',
        card_pending_ads: 'Anzeigen zur Prüfung',
        card_pending_reports: 'Offene Meldungen',
        card_pending_withdrawals: 'Ausstehende Auszahlungen',
        stat_total_doctors: 'Ärzte gesamt',
        stat_total_facilities: 'Einrichtungen gesamt',
        stat_total_users: 'Nutzer gesamt',
        stat_total_appointments: 'Termine gesamt',
        quick_actions: 'Admin-Werkzeuge & Rechte',
        no_permissions_hint: 'Derzeit keine weiteren Admin-Rechte erteilt — wenden Sie sich an den Eigentümer.',
        action_my_tasks: 'Meine Aufgaben',
        action_pending_queue: 'Offene Anträge',
        action_verification_v2: 'Erweiterte Prüfung (v2)',
        action_doctors_dir: 'Ärzteverzeichnis',
        action_facilities_dir: 'Einrichtungsverzeichnis',
        action_publications: 'Beitragsprüfung',
        action_paid_ads: 'Anzeigenmoderation',
        action_moderation: 'Inhaltsmoderation',
        action_support_tickets: 'Support-Tickets',
        action_withdrawals: 'Arztauszahlungen',
        action_patient_refunds: 'Patientenerstattungen',
        action_verification_stats: 'Prüfungsstatistiken',
        action_fraud_events: 'Betrugsmeldungen',
        action_suspicious_docs: 'Verdächtige Dokumente',
        action_intelligence: 'Risiko-Analyse',
        action_platform_stats: 'Plattformstatistiken',
      },
      tasks: {
        back_to_admin: 'Admin-Bereich',
        title: 'Meine Aufgaben',
        subtitle: 'Vom Eigentümer zugewiesene Aufgaben',
        filter_all: 'Alle',
        filter_open: 'Offen',
        filter_in_progress: 'In Bearbeitung',
        filter_completed: 'Erledigt',
        empty: 'Keine passenden Aufgaben',
        priority_urgent: 'Dringend',
        priority_high: 'Hoch',
        priority_medium: 'Mittel',
        priority_low: 'Niedrig',
        status_open: 'Offen',
        status_in_progress: 'In Bearbeitung',
        status_completed: 'Erledigt',
        status_cancelled: 'Abgebrochen',
        assigned_at: 'Zugewiesen am',
        due_at: 'Fällig am',
        assigned_by: 'Zugewiesen von',
        start_btn: 'Starten',
        complete_btn: 'Abschließen',
        notes_placeholder: 'Notizen hinzufügen (optional)...',
        update_success: '✅ Aufgabe aktualisiert',
        update_error: '❌ Aufgabe konnte nicht aktualisiert werden',
      },
      ads: {
        back_to_admin: 'Admin-Bereich',
        title: 'Anzeigenmoderation',
        subtitle: 'Bezahlte Anzeigen freigeben, pausieren oder ablehnen',
        owner_pricing_link: '⚙️ Preise (Eigentümer)',
        status_pending_review: 'Zur Prüfung',
        status_active: 'Aktiv',
        status_paused: 'Pausiert',
        status_rejected: 'Abgelehnt',
        status_pending_payment: 'Zahlung ausstehend',
        status_expired: 'Abgelaufen',
        status_all: 'Alle',
        paid: 'Bezahlt',
        approve: 'Freigeben',
        reject: 'Ablehnen',
        pause: 'Pausieren',
        reject_placeholder: 'Ablehnungsgrund angeben...',
        confirm_reject: 'Ablehnung bestätigen',
        cancel: 'Abbrechen',
        empty: 'Keine Anzeigen vorhanden',
        load_error: 'Anzeigen konnten nicht geladen werden',
        action_error: 'Aktion fehlgeschlagen',
        action_approve_done: '✅ Anzeige freigegeben',
        action_reject_done: '✅ Anzeige abgelehnt',
        action_pause_done: '✅ Anzeige pausiert',
      },
      doctors: {
        back_to_admin: 'Admin-Bereich',
        title: 'Ärzteverzeichnis & Anträge',
        count_label: '{count} Ärzte',
        search_placeholder: 'Name, Fachrichtung, Lizenz, E-Mail...',
        filter_pending_all: 'Ausstehend',
        filter_documents_review: 'Dokumentprüfung',
        filter_approved: 'Freigegeben',
        filter_rejected: 'Abgelehnt',
        filter_all: 'Alle',
        status_pending: 'Ausstehend',
        status_documents_review: 'Dokumentprüfung',
        status_approved: 'Freigegeben',
        status_rejected: 'Abgelehnt',
        license_expired: 'Lizenz abgelaufen',
        license_expiring_soon: 'Läuft bald ab',
        review_docs: 'Dokumente',
        approve: 'Freigeben',
        reject: 'Ablehnen',
        reject_placeholder: 'Ablehnungsgrund...',
        confirm_reject: 'Ablehnung bestätigen',
        cancel: 'Abbrechen',
        empty: 'Keine Ärzte gefunden',
        approved_msg: '✅ Arzt freigegeben',
        rejected_msg: '✅ Antrag abgelehnt',
        action_error: '❌ Aktion fehlgeschlagen',
      },
      facilities: {
        back_to_admin: 'Admin-Bereich',
        title: 'Einrichtungen & Anträge',
        count_label: '{count} Einrichtungen',
        search_placeholder: 'Name, Stadt, Lizenz, E-Mail...',
        filter_pending_all: 'Ausstehend',
        filter_approved: 'Freigegeben',
        filter_rejected: 'Abgelehnt',
        filter_all: 'Alle',
        status_pending: 'Ausstehend',
        status_documents_review: 'Dokumentprüfung',
        status_approved: 'Freigegeben',
        status_rejected: 'Abgelehnt',
        license_expired: 'Lizenz abgelaufen',
        license_expiring_soon: 'Läuft bald ab',
        review_docs: 'Dokumente prüfen',
        approve: 'Freigeben',
        reject: 'Ablehnen',
        reject_placeholder: 'Ablehnungsgrund...',
        confirm_reject: 'Ablehnung bestätigen',
        cancel: 'Abbrechen',
        empty: 'Keine Einrichtungen gefunden',
        approved_msg: '✅ Einrichtung freigegeben',
        rejected_msg: '✅ Antrag abgelehnt',
        action_error: '❌ Aktion fehlgeschlagen',
      },
    },
  },
  tr: {
    nav: {
      admin_tasks: '📋 Görevlerim',
      admin_ads: '📢 Reklamlar',
      moderation: '🔎 Denetim',
    },
    adminPanel: {
      hub: {
        title: 'Yönetici Kontrol Merkezi',
        welcome: 'Hoş geldiniz, {name}',
        owner_full_access: 'Tam Sahip Yetkisi',
        granted_perms_count: '{count} aktif yetki',
        back_to_owner: 'Sahip Paneli',
        tasks_banner_title: 'Size atanmış {count} açık görev var',
        tasks_banner_desc: 'Sahip tarafından atanan görevleri inceleyin ve durumunu güncelleyin.',
        open_tasks_btn: 'Görevleri Gör',
        card_pending_doctors: 'Onay Bekleyen Doktorlar',
        card_pending_facilities: 'Onay Bekleyen Kurumlar',
        card_my_tasks: 'Açık Görevlerim',
        card_open_tickets: 'Açık Destek Talepleri',
        card_pending_publications: 'Bekleyen Yayınlar',
        card_pending_ads: 'İncelenecek Reklamlar',
        card_pending_reports: 'Bekleyen Şikayetler',
        card_pending_withdrawals: 'Bekleyen Çekimler',
        stat_total_doctors: 'Toplam Doktor',
        stat_total_facilities: 'Toplam Kurum',
        stat_total_users: 'Toplam Kullanıcı',
        stat_total_appointments: 'Toplam Randevu',
        quick_actions: 'Yönetici Araçları ve Yetkiler',
        no_permissions_hint: 'Henüz ek yönetici yetkisi verilmemiş — Sahiple iletişime geçin.',
        action_my_tasks: 'Atanan Görevlerim',
        action_pending_queue: 'Bekleyen Başvurular',
        action_verification_v2: 'Gelişmiş Doğrulama (v2)',
        action_doctors_dir: 'Doktor Dizini',
        action_facilities_dir: 'Kurum Dizini',
        action_publications: 'Yayın İnceleme',
        action_paid_ads: 'Ücretli Reklam Denetimi',
        action_moderation: 'İçerik Denetimi',
        action_support_tickets: 'Destek Talepleri',
        action_withdrawals: 'Doktor Çekimleri',
        action_patient_refunds: 'Hasta İadeleri',
        action_verification_stats: 'Doğrulama İstatistikleri',
        action_fraud_events: 'Sahtecilik Olayları',
        action_suspicious_docs: 'Şüpheli Belgeler',
        action_intelligence: 'Risk İstihbaratı',
        action_platform_stats: 'Platform İstatistikleri',
      },
      tasks: {
        back_to_admin: 'Yönetim Merkezi',
        title: 'Atanan Görevlerim',
        subtitle: 'Sahip tarafından size atanan görevler',
        filter_all: 'Tümü',
        filter_open: 'Açık',
        filter_in_progress: 'Devam Ediyor',
        filter_completed: 'Tamamlandı',
        empty: 'Eşleşen görev yok',
        priority_urgent: 'Acil',
        priority_high: 'Yüksek',
        priority_medium: 'Orta',
        priority_low: 'Düşük',
        status_open: 'Açık',
        status_in_progress: 'Devam Ediyor',
        status_completed: 'Tamamlandı',
        status_cancelled: 'İptal',
        assigned_at: 'Atanma',
        due_at: 'Son tarih',
        assigned_by: 'Atayan',
        start_btn: 'Başlat',
        complete_btn: 'Tamamla',
        notes_placeholder: 'İlerleme veya sonuç notu ekleyin (isteğe bağlı)...',
        update_success: '✅ Görev güncellendi',
        update_error: '❌ Görev güncellenemedi',
      },
      ads: {
        back_to_admin: 'Yönetim Merkezi',
        title: 'Ücretli Reklam Denetimi',
        subtitle: 'Ücretli reklamları onaylayın, duraklatın veya reddedin',
        owner_pricing_link: '⚙️ Reklam Fiyatları (Sahip)',
        status_pending_review: 'İncelemede',
        status_active: 'Aktif',
        status_paused: 'Duraklatıldı',
        status_rejected: 'Reddedildi',
        status_pending_payment: 'Ödeme Bekliyor',
        status_expired: 'Süresi Doldu',
        status_all: 'Tümü',
        paid: 'Ödendi',
        approve: 'Onayla ve Yayınla',
        reject: 'Reddet',
        pause: 'Duraklat',
        reject_placeholder: 'Ret nedenini yazın...',
        confirm_reject: 'Reddi Onayla',
        cancel: 'İptal',
        empty: 'Bu sekmede reklam yok',
        load_error: 'Reklamlar yüklenemedi',
        action_error: 'İşlem başarısız',
        action_approve_done: '✅ Reklam onaylandı',
        action_reject_done: '✅ Reklam reddedildi',
        action_pause_done: '✅ Reklam duraklatıldı',
      },
      doctors: {
        back_to_admin: 'Yönetim Merkezi',
        title: 'Doktor Dizini ve Başvurular',
        count_label: '{count} doktor',
        search_placeholder: 'Ad, uzmanlık, lisans, e-posta...',
        filter_pending_all: 'Bekleyenler',
        filter_documents_review: 'Belge İnceleme',
        filter_approved: 'Onaylı',
        filter_rejected: 'Reddedilen',
        filter_all: 'Tümü',
        status_pending: 'Beklemede',
        status_documents_review: 'Belge İnceleme',
        status_approved: 'Onaylı',
        status_rejected: 'Reddedildi',
        license_expired: 'Lisans Süresi Dolmuş',
        license_expiring_soon: 'Yakında Doluyor',
        review_docs: 'Belgeler',
        approve: 'Onayla',
        reject: 'Reddet',
        reject_placeholder: 'Ret nedeni...',
        confirm_reject: 'Reddi Onayla',
        cancel: 'İptal',
        empty: 'Doktor bulunamadı',
        approved_msg: '✅ Doktor onaylandı',
        rejected_msg: '✅ Başvuru reddedildi',
        action_error: '❌ İşlem başarısız',
      },
      facilities: {
        back_to_admin: 'Yönetim Merkezi',
        title: 'Kurum Dizini ve Başvurular',
        count_label: '{count} kurum',
        search_placeholder: 'Ad, şehir, lisans, e-posta...',
        filter_pending_all: 'Bekleyenler',
        filter_approved: 'Onaylı',
        filter_rejected: 'Reddedilen',
        filter_all: 'Tümü',
        status_pending: 'Beklemede',
        status_documents_review: 'Belge İnceleme',
        status_approved: 'Onaylı',
        status_rejected: 'Reddedildi',
        license_expired: 'Lisans Süresi Dolmuş',
        license_expiring_soon: 'Yakında Doluyor',
        review_docs: 'Belgeleri İncele',
        approve: 'Onayla',
        reject: 'Reddet',
        reject_placeholder: 'Ret nedeni...',
        confirm_reject: 'Reddi Onayla',
        cancel: 'İptal',
        empty: 'Kurum bulunamadı',
        approved_msg: '✅ Kurum onaylandı',
        rejected_msg: '✅ Başvuru reddedildi',
        action_error: '❌ İşlem başarısız',
      },
    },
  },
  ru: {
    nav: {
      admin_tasks: '📋 Мои задачи',
      admin_ads: '📢 Реклама',
      moderation: '🔎 Модерация',
    },
    adminPanel: {
      hub: {
        title: 'Панель администратора',
        welcome: 'Добро пожаловать, {name}',
        owner_full_access: 'Полный доступ владельца',
        granted_perms_count: 'Активных прав: {count}',
        back_to_owner: 'Панель владельца',
        tasks_banner_title: 'У вас {count} открытых назначенных задач',
        tasks_banner_desc: 'Проверьте задачи от владельца и обновите их статус.',
        open_tasks_btn: 'Открыть задачи',
        card_pending_doctors: 'Врачи на проверке',
        card_pending_facilities: 'Клиники на проверке',
        card_my_tasks: 'Мои открытые задачи',
        card_open_tickets: 'Открытые тикеты',
        card_pending_publications: 'Публикации на проверке',
        card_pending_ads: 'Реклама на проверке',
        card_pending_reports: 'Открытые жалобы',
        card_pending_withdrawals: 'Ожидающие выплаты',
        stat_total_doctors: 'Всего врачей',
        stat_total_facilities: 'Всего клиник',
        stat_total_users: 'Всего пользователей',
        stat_total_appointments: 'Всего записей',
        quick_actions: 'Инструменты и права',
        no_permissions_hint: 'Дополнительные права не выданы — обратитесь к владельцу.',
        action_my_tasks: 'Мои задачи',
        action_pending_queue: 'Очередь заявок',
        action_verification_v2: 'Расширенная проверка (v2)',
        action_doctors_dir: 'Реестр врачей',
        action_facilities_dir: 'Реестр клиник',
        action_publications: 'Проверка публикаций',
        action_paid_ads: 'Модерация рекламы',
        action_moderation: 'Модерация и жалобы',
        action_support_tickets: 'Тикеты поддержки',
        action_withdrawals: 'Выплаты врачам',
        action_patient_refunds: 'Возвраты пациентам',
        action_verification_stats: 'Статистика проверок',
        action_fraud_events: 'События мошенничества',
        action_suspicious_docs: 'Подозрительные документы',
        action_intelligence: 'Анализ рисков',
        action_platform_stats: 'Статистика платформы',
      },
      tasks: {
        back_to_admin: 'Панель админа',
        title: 'Мои задачи',
        subtitle: 'Задачи, назначенные владельцем',
        filter_all: 'Все',
        filter_open: 'Открытые',
        filter_in_progress: 'В работе',
        filter_completed: 'Завершённые',
        empty: 'Подходящих задач нет',
        priority_urgent: 'Срочно',
        priority_high: 'Высокий',
        priority_medium: 'Средний',
        priority_low: 'Низкий',
        status_open: 'Открыта',
        status_in_progress: 'В работе',
        status_completed: 'Завершена',
        status_cancelled: 'Отменена',
        assigned_at: 'Назначена',
        due_at: 'Срок',
        assigned_by: 'Назначил',
        start_btn: 'Начать',
        complete_btn: 'Завершить',
        notes_placeholder: 'Добавьте заметку (необязательно)...',
        update_success: '✅ Задача обновлена',
        update_error: '❌ Не удалось обновить задачу',
      },
      ads: {
        back_to_admin: 'Панель админа',
        title: 'Модерация рекламы',
        subtitle: 'Одобряйте, приостанавливайте или отклоняйте рекламу',
        owner_pricing_link: '⚙️ Тарифы (Владелец)',
        status_pending_review: 'На проверке',
        status_active: 'Активна',
        status_paused: 'Пауза',
        status_rejected: 'Отклонена',
        status_pending_payment: 'Ожидает оплаты',
        status_expired: 'Истекла',
        status_all: 'Все',
        paid: 'Оплачено',
        approve: 'Одобрить',
        reject: 'Отклонить',
        pause: 'Приостановить',
        reject_placeholder: 'Причина отклонения...',
        confirm_reject: 'Подтвердить отказ',
        cancel: 'Отмена',
        empty: 'В этой вкладке нет объявлений',
        load_error: 'Не удалось загрузить объявления',
        action_error: 'Ошибка операции',
        action_approve_done: '✅ Объявление одобрено',
        action_reject_done: '✅ Объявление отклонено',
        action_pause_done: '✅ Объявление приостановлено',
      },
      doctors: {
        back_to_admin: 'Панель админа',
        title: 'Реестр и заявки врачей',
        count_label: 'Врачей: {count}',
        search_placeholder: 'Имя, специализация, лицензия, email...',
        filter_pending_all: 'Ожидающие',
        filter_documents_review: 'Проверка документов',
        filter_approved: 'Одобренные',
        filter_rejected: 'Отклонённые',
        filter_all: 'Все',
        status_pending: 'Ожидает',
        status_documents_review: 'Проверка документов',
        status_approved: 'Одобрен',
        status_rejected: 'Отклонён',
        license_expired: 'Лицензия истекла',
        license_expiring_soon: 'Скоро истекает',
        review_docs: 'Документы',
        approve: 'Одобрить',
        reject: 'Отклонить',
        reject_placeholder: 'Причина отклонения...',
        confirm_reject: 'Подтвердить отказ',
        cancel: 'Отмена',
        empty: 'Врачи не найдены',
        approved_msg: '✅ Врач одобрен',
        rejected_msg: '✅ Заявка отклонена',
        action_error: '❌ Ошибка операции',
      },
      facilities: {
        back_to_admin: 'Панель админа',
        title: 'Реестр и заявки клиник',
        count_label: 'Клиник: {count}',
        search_placeholder: 'Название, город, лицензия, email...',
        filter_pending_all: 'Ожидающие',
        filter_approved: 'Одобренные',
        filter_rejected: 'Отклонённые',
        filter_all: 'Все',
        status_pending: 'Ожидает',
        status_documents_review: 'Проверка документов',
        status_approved: 'Одобрена',
        status_rejected: 'Отклонена',
        license_expired: 'Лицензия истекла',
        license_expiring_soon: 'Скоро истекает',
        review_docs: 'Проверить документы',
        approve: 'Одобрить',
        reject: 'Отклонить',
        reject_placeholder: 'Причина отклонения...',
        confirm_reject: 'Подтвердить отказ',
        cancel: 'Отмена',
        empty: 'Клиники не найдены',
        approved_msg: '✅ Клиника одобрена',
        rejected_msg: '✅ Заявка отклонена',
        action_error: '❌ Ошибка операции',
      },
    },
  },
  zh: {
    nav: {
      admin_tasks: '📋 我的任务',
      admin_ads: '📢 付费广告',
      moderation: '🔎 内容审核',
    },
    adminPanel: {
      hub: {
        title: '管理员控制中心',
        welcome: '欢迎，{name}',
        owner_full_access: '所有者完全权限',
        granted_perms_count: '{count} 项已授权权限',
        back_to_owner: '所有者面板',
        tasks_banner_title: '您有 {count} 项待处理任务',
        tasks_banner_desc: '查看所有者分配的任务并更新处理进度。',
        open_tasks_btn: '查看任务',
        card_pending_doctors: '待审核医生',
        card_pending_facilities: '待审核机构',
        card_my_tasks: '我的待办任务',
        card_open_tickets: '未关闭工单',
        card_pending_publications: '待审核文章',
        card_pending_ads: '待审核广告',
        card_pending_reports: '待处理举报',
        card_pending_withdrawals: '待处理提现',
        stat_total_doctors: '医生总数',
        stat_total_facilities: '机构总数',
        stat_total_users: '用户总数',
        stat_total_appointments: '预约总数',
        quick_actions: '管理工具与权限',
        no_permissions_hint: '尚未授予额外管理员权限，请联系所有者。',
        action_my_tasks: '我的任务',
        action_pending_queue: '待审申请队列',
        action_verification_v2: '高级认证审核 (v2)',
        action_doctors_dir: '医生名录',
        action_facilities_dir: '机构名录',
        action_publications: '文章审核',
        action_paid_ads: '广告审核',
        action_moderation: '内容审核与举报',
        action_support_tickets: '客服工单',
        action_withdrawals: '医生提现',
        action_patient_refunds: '患者退款',
        action_verification_stats: '审核统计',
        action_fraud_events: '欺诈事件',
        action_suspicious_docs: '可疑证件',
        action_intelligence: '风险情报',
        action_platform_stats: '平台统计',
      },
      tasks: {
        back_to_admin: '管理中心',
        title: '我的任务',
        subtitle: '所有者分配给您的任务及进度',
        filter_all: '全部',
        filter_open: '待开始',
        filter_in_progress: '进行中',
        filter_completed: '已完成',
        empty: '暂无匹配任务',
        priority_urgent: '紧急',
        priority_high: '高',
        priority_medium: '中',
        priority_low: '低',
        status_open: '待开始',
        status_in_progress: '进行中',
        status_completed: '已完成',
        status_cancelled: '已取消',
        assigned_at: '分配时间',
        due_at: '截止时间',
        assigned_by: '分配人',
        start_btn: '开始处理',
        complete_btn: '标记完成',
        notes_placeholder: '添加处理说明（可选）...',
        update_success: '✅ 任务状态已更新',
        update_error: '❌ 更新任务失败',
      },
      ads: {
        back_to_admin: '管理中心',
        title: '付费广告审核',
        subtitle: '批准、暂停或拒绝付费广告申请',
        owner_pricing_link: '⚙️ 广告定价（所有者）',
        status_pending_review: '待审核',
        status_active: '投放中',
        status_paused: '已暂停',
        status_rejected: '已拒绝',
        status_pending_payment: '待付款',
        status_expired: '已过期',
        status_all: '全部',
        paid: '已支付',
        approve: '批准并发布',
        reject: '拒绝',
        pause: '暂停',
        reject_placeholder: '请输入拒绝原因...',
        confirm_reject: '确认拒绝',
        cancel: '取消',
        empty: '当前分类暂无广告',
        load_error: '无法加载广告列表',
        action_error: '操作失败',
        action_approve_done: '✅ 广告已批准并发布',
        action_reject_done: '✅ 广告已拒绝',
        action_pause_done: '✅ 广告已暂停',
      },
      doctors: {
        back_to_admin: '管理中心',
        title: '医生名录与审核',
        count_label: '共 {count} 位医生',
        search_placeholder: '搜索姓名、专科、执照号、邮箱...',
        filter_pending_all: '待审核',
        filter_documents_review: '证件审核中',
        filter_approved: '已批准',
        filter_rejected: '已拒绝',
        filter_all: '全部',
        status_pending: '待处理',
        status_documents_review: '证件审核中',
        status_approved: '已批准',
        status_rejected: '已拒绝',
        license_expired: '执照已过期',
        license_expiring_soon: '即将到期',
        review_docs: '查看证件',
        approve: '批准',
        reject: '拒绝',
        reject_placeholder: '输入拒绝原因...',
        confirm_reject: '确认拒绝',
        cancel: '取消',
        empty: '未找到匹配的医生',
        approved_msg: '✅ 已批准医生',
        rejected_msg: '✅ 已拒绝申请',
        action_error: '❌ 操作失败',
      },
      facilities: {
        back_to_admin: '管理中心',
        title: '医疗机构名录与审核',
        count_label: '共 {count} 家机构',
        search_placeholder: '搜索名称、城市、执照号、邮箱...',
        filter_pending_all: '待审核',
        filter_approved: '已批准',
        filter_rejected: '已拒绝',
        filter_all: '全部',
        status_pending: '待处理',
        status_documents_review: '证件审核中',
        status_approved: '已批准',
        status_rejected: '已拒绝',
        license_expired: '执照已过期',
        license_expiring_soon: '即将到期',
        review_docs: '审核证件',
        approve: '批准',
        reject: '拒绝',
        reject_placeholder: '输入拒绝原因...',
        confirm_reject: '确认拒绝',
        cancel: '取消',
        empty: '未找到匹配的机构',
        approved_msg: '✅ 已批准机构',
        rejected_msg: '✅ 已拒绝申请',
        action_error: '❌ 操作失败',
      },
    },
  },
}

for (const [loc, patch] of Object.entries(LOCALE_UPDATES)) {
  mergeLocaleJson(`src/messages/${loc}.json`, (data) => {
    data.nav = { ...(data.nav ?? {}), ...patch.nav }
    data.adminPanel = {
      ...(data.adminPanel ?? {}),
      hub: { ...(data.adminPanel?.hub ?? {}), ...patch.adminPanel.hub },
      tasks: { ...(data.adminPanel?.tasks ?? {}), ...patch.adminPanel.tasks },
      ads: { ...(data.adminPanel?.ads ?? {}), ...patch.adminPanel.ads },
      doctors: { ...(data.adminPanel?.doctors ?? {}), ...patch.adminPanel.doctors },
      facilities: { ...(data.adminPanel?.facilities ?? {}), ...patch.adminPanel.facilities },
    }
  })
}

console.log(JSON.stringify(stats))
if (stats.warnings.length > 0) {
  process.exitCode = 1
}
