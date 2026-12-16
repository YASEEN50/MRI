// upgrade-facility-role.mjs
// Standalone, idempotent, Windows-CRLF-safe upgrade script for the FACILITY role.
// Run from project root: node upgrade-facility-role.mjs
import fs from 'node:fs'
import path from 'node:path'

const ROOT = process.env.MRI_TARGET_DIR ? path.resolve(process.env.MRI_TARGET_DIR) : process.cwd()
const stats = { created: 0, updated: 0, skipped: 0, warnings: [] }

function abs(rel) {
  return path.join(ROOT, rel)
}

function ensureDir(filePath) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true })
}

function writeFile(rel, content) {
  const full = abs(rel)
  ensureDir(full)
  const normalized = content.replace(/\r\n/g, '\n')
  if (fs.existsSync(full)) {
    const raw = fs.readFileSync(full, 'utf8')
    const eol = raw.includes('\r\n') ? '\r\n' : '\n'
    const current = raw.replace(/\r\n/g, '\n')
    if (current === normalized) {
      stats.skipped++
      return
    }
    fs.writeFileSync(full, normalized.replace(/\n/g, eol), 'utf8')
    stats.updated++
    console.log('updated:', rel)
  } else {
    fs.writeFileSync(full, normalized, 'utf8')
    stats.created++
    console.log('created:', rel)
  }
}

function patchFile(rel, fn) {
  const full = abs(rel)
  if (!fs.existsSync(full)) {
    stats.warnings.push(`Missing file for patch: ${rel}`)
    return
  }
  const raw = fs.readFileSync(full, 'utf8')
  const eol = raw.includes('\r\n') ? '\r\n' : '\n'
  const src = raw.replace(/\r\n/g, '\n')
  const next = fn(src)
  if (typeof next !== 'string' || next === src) {
    stats.skipped++
    return
  }
  fs.writeFileSync(full, next.replace(/\n/g, eol), 'utf8')
  stats.updated++
  console.log('patched:', rel)
}

function patchJsonFile(rel, updater) {
  const full = abs(rel)
  if (!fs.existsSync(full)) {
    stats.warnings.push(`Missing JSON file: ${rel}`)
    return
  }
  const raw = fs.readFileSync(full, 'utf8')
  const eol = raw.includes('\r\n') ? '\r\n' : '\n'
  const obj = JSON.parse(raw)
  const changed = updater(obj)
  if (!changed) {
    stats.skipped++
    return
  }
  const out = (JSON.stringify(obj, null, 2) + '\n').replace(/\n/g, eol)
  fs.writeFileSync(full, out, 'utf8')
  stats.updated++
  console.log('json:', rel)
}

function run() {
  console.log('Starting Facility Role Upgrade...\n')

  // ---------------------------------------------------------------------------
  // 1. Helpers & Validation
  // ---------------------------------------------------------------------------
  writeFile(
    'src/lib/facility/availability-validation.ts',
    `import { DayOfWeek } from '@prisma/client'

export interface FacilitySlotInput {
  day: DayOfWeek
  startTime: string
  endTime: string
  slotMinutes: number
  isActive: boolean
}

function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number)
  return h * 60 + m
}

export function validateFacilityAvailabilitySlots(slots: FacilitySlotInput[]): string | null {
  const seenDays = new Set<DayOfWeek>()
  for (const slot of slots) {
    if (seenDays.has(slot.day)) {
      return \`يوم مكرر في الجدول: \${slot.day}\`
    }
    seenDays.add(slot.day)
    if (slot.isActive && toMinutes(slot.endTime) <= toMinutes(slot.startTime)) {
      return \`وقت النهاية يجب أن يكون بعد وقت البداية ليوم \${slot.day}\`
    }
    if (slot.slotMinutes < 10 || slot.slotMinutes > 180) {
      return 'مدة الموعد يجب أن تكون بين 10 و 180 دقيقة'
    }
  }
  return null
}
`,
  )

  writeFile(
    'src/lib/reviews/update-facility-rating.ts',
    `import { prisma } from '@/lib/prisma'

export async function refreshFacilityRatingStats(facilityId: string) {
  const stats = await prisma.review.aggregate({
    where: { facilityId, isVisible: true, deletedAt: null },
    _avg: { rating: true },
    _count: { rating: true },
  })

  await prisma.facilityProfile.update({
    where: { id: facilityId },
    data: {
      averageRating: stats._avg.rating ?? 0,
      totalReviews: stats._count.rating,
    },
  })
}
`,
  )

  writeFile(
    'src/lib/reviews/create-facility-review.ts',
    `import { prisma } from '@/lib/prisma'
import { AppointmentStatus } from '@prisma/client'
import { notifyReviewReceived } from '@/lib/reviews/notifications'
import { refreshFacilityRatingStats } from '@/lib/reviews/update-facility-rating'
import type { CreateReviewResult } from '@/lib/reviews/create-review'

export interface CreateFacilityReviewInput {
  clientUserId: string
  facilityId: string
  appointmentId: string
  rating: number
  comment?: string
}

export async function createFacilityReview(
  input: CreateFacilityReviewInput,
): Promise<CreateReviewResult> {
  const facility = await prisma.facilityProfile.findFirst({
    where: { id: input.facilityId, deletedAt: null },
    select: { id: true },
  })
  if (!facility) {
    return { ok: false, message: 'المنشأة غير موجودة', status: 404 }
  }

  const appointment = await prisma.appointment.findFirst({
    where: {
      id: input.appointmentId,
      clientId: input.clientUserId,
      facilityId: input.facilityId,
      status: AppointmentStatus.COMPLETED,
      deletedAt: null,
    },
  })
  if (!appointment) {
    return {
      ok: false,
      message: 'يمكن التقييم فقط بعد إتمام موعد مكتمل مع هذه المنشأة',
      status: 403,
    }
  }

  const existing = await prisma.review.findFirst({
    where: { appointmentId: input.appointmentId },
  })
  if (existing) {
    return { ok: false, message: 'لقد قمت بتقييم هذا الموعد مسبقاً', status: 409 }
  }

  const review = await prisma.review.create({
    data: {
      clientId: input.clientUserId,
      facilityId: input.facilityId,
      doctorId: appointment.doctorId ?? undefined,
      appointmentId: input.appointmentId,
      rating: input.rating,
      comment: input.comment,
    },
  })

  await refreshFacilityRatingStats(input.facilityId)
  notifyReviewReceived(review.id).catch(console.error)

  return { ok: true, reviewId: review.id, rating: review.rating }
}
`,
  )

  // ---------------------------------------------------------------------------
  // 2. New Facility APIs
  // ---------------------------------------------------------------------------
  writeFile(
    'src/app/api/facility/availability/route.ts',
    `import { NextRequest } from 'next/server'
import { DayOfWeek } from '@prisma/client'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { ok, fromAppError, serverError } from '@/lib/api-response'
import { requireFacilityProfile } from '@/lib/facility/require-facility-profile'
import { validateFacilityAvailabilitySlots } from '@/lib/facility/availability-validation'

const SlotSchema = z.object({
  day: z.nativeEnum(DayOfWeek),
  startTime: z.string().regex(/^\\d{2}:\\d{2}$/),
  endTime: z.string().regex(/^\\d{2}:\\d{2}$/),
  slotMinutes: z.number().min(10).max(180).default(30),
  isActive: z.boolean().default(true),
})

const Schema = z.array(SlotSchema)

export async function GET() {
  try {
    const auth = await requireFacilityProfile()
    if (!auth.success) return fromAppError(auth.error)

    const slots = await prisma.availability.findMany({
      where: { facilityId: auth.facilityId },
      orderBy: { dayOfWeek: 'asc' },
    })

    return ok(
      slots.map((s) => ({
        id: s.id,
        day: s.dayOfWeek,
        startTime: s.startTime,
        endTime: s.endTime,
        slotMinutes: s.slotMinutes,
        isActive: s.isActive,
      })),
    )
  } catch (err) {
    console.error('[GET /api/facility/availability]', err)
    return serverError()
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await requireFacilityProfile()
    if (!auth.success) return fromAppError(auth.error)

    const body = await req.json()
    const parsed = Schema.safeParse(body)
    if (!parsed.success) {
      return ok({ error: true, message: 'بيانات غير صحيحة' })
    }

    const validationError = validateFacilityAvailabilitySlots(parsed.data)
    if (validationError) {
      return ok({ error: true, message: validationError })
    }

    await prisma.$transaction([
      prisma.availability.deleteMany({ where: { facilityId: auth.facilityId } }),
      prisma.availability.createMany({
        data: parsed.data.map((s) => ({
          facilityId: auth.facilityId,
          dayOfWeek: s.day,
          startTime: s.startTime,
          endTime: s.endTime,
          slotMinutes: s.slotMinutes,
          isActive: s.isActive,
        })),
      }),
    ])

    return ok({ message: 'تم حفظ أوقات عمل المنشأة بنجاح' })
  } catch (err) {
    console.error('[POST /api/facility/availability]', err)
    return serverError()
  }
}
`,
  )

  writeFile(
    'src/app/api/facility/overview/route.ts',
    `import { AppointmentStatus } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { ok, fromAppError, serverError } from '@/lib/api-response'
import { requireFacilityProfile } from '@/lib/facility/require-facility-profile'
import { buildFacilityAppointmentWhere } from '@/lib/facility/appointment-scope'

export async function GET() {
  try {
    const auth = await requireFacilityProfile()
    if (!auth.success) return fromAppError(auth.error)

    const now = new Date()
    const [
      facility,
      totalDoctors,
      activeDoctors,
      departmentsCount,
      activeShiftsNow,
      availabilityCount,
      apptWhere,
    ] = await Promise.all([
      prisma.facilityProfile.findUnique({
        where: { id: auth.facilityId },
        select: {
          id: true,
          name: true,
          type: true,
          approvalStatus: true,
          approvalNotes: true,
          licenseNumber: true,
          licenseExpiryDate: true,
          averageRating: true,
          totalReviews: true,
        },
      }),
      prisma.doctorFacility.count({ where: { facilityId: auth.facilityId } }),
      prisma.doctorFacility.count({ where: { facilityId: auth.facilityId, isActive: true } }),
      prisma.facilityDepartment.count({ where: { facilityId: auth.facilityId, isActive: true } }),
      prisma.onCallShift.count({
        where: {
          facilityId: auth.facilityId,
          isPublished: true,
          startsAt: { lte: now },
          endsAt: { gt: now },
        },
      }),
      prisma.availability.count({ where: { facilityId: auth.facilityId, isActive: true } }),
      buildFacilityAppointmentWhere(auth.facilityId),
    ])

    const [totalAppointments, pendingAppointments, confirmedAppointments, completedAppointments] =
      await Promise.all([
        prisma.appointment.count({ where: apptWhere }),
        prisma.appointment.count({ where: { ...apptWhere, status: AppointmentStatus.PENDING } }),
        prisma.appointment.count({ where: { ...apptWhere, status: AppointmentStatus.CONFIRMED } }),
        prisma.appointment.count({ where: { ...apptWhere, status: AppointmentStatus.COMPLETED } }),
      ])

    return ok({
      facilityId: auth.facilityId,
      name: facility?.name ?? '',
      type: facility?.type ?? '',
      approvalStatus: facility?.approvalStatus ?? 'PENDING',
      approvalNotes: facility?.approvalNotes ?? null,
      licenseNumber: facility?.licenseNumber ?? '',
      licenseExpiryDate: facility?.licenseExpiryDate?.toISOString() ?? null,
      totalDoctors,
      activeDoctors,
      departmentsCount,
      activeShiftsNow,
      hasAvailability: availabilityCount > 0,
      availabilityDaysCount: availabilityCount,
      totalAppointments,
      pendingAppointments,
      confirmedAppointments,
      completedAppointments,
      averageRating: Number(facility?.averageRating ?? 0),
      totalReviews: facility?.totalReviews ?? 0,
    })
  } catch (err) {
    console.error('[GET /api/facility/overview]', err)
    return serverError()
  }
}
`,
  )

  writeFile(
    'src/app/api/facility/doctors/search/route.ts',
    `import { NextRequest } from 'next/server'
import { ApprovalStatus } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { ok, fromAppError, serverError } from '@/lib/api-response'
import { requireFacilityProfile } from '@/lib/facility/require-facility-profile'
import { buildDoctorTextSearch } from '@/lib/doctors/search-text'

export async function GET(req: NextRequest) {
  try {
    const auth = await requireFacilityProfile()
    if (!auth.success) return fromAppError(auth.error)

    const q = (req.nextUrl.searchParams.get('q') ?? '').trim()
    const linked = await prisma.doctorFacility.findMany({
      where: { facilityId: auth.facilityId },
      select: { doctorId: true },
    })
    const linkedIds = new Set(linked.map((r) => r.doctorId))

    const doctors = await prisma.doctorProfile.findMany({
      where: {
        deletedAt: null,
        approvalStatus: ApprovalStatus.APPROVED,
        user: { isActive: true },
        ...(q ? buildDoctorTextSearch(q) : {}),
      },
      take: 20,
      orderBy: [{ averageRating: 'desc' }, { totalReviews: 'desc' }],
      select: {
        id: true,
        firstName: true,
        lastName: true,
        specialization: true,
        city: true,
        avatarUrl: true,
        averageRating: true,
        yearsOfExperience: true,
      },
    })

    return ok(
      doctors.map((d) => ({
        id: d.id,
        fullName: \`\${d.firstName} \${d.lastName}\`,
        firstName: d.firstName,
        lastName: d.lastName,
        specialization: d.specialization,
        city: d.city,
        avatarUrl: d.avatarUrl,
        averageRating: Number(d.averageRating),
        yearsOfExperience: d.yearsOfExperience,
        isAlreadyLinked: linkedIds.has(d.id),
      })),
    )
  } catch (err) {
    console.error('[GET /api/facility/doctors/search]', err)
    return serverError()
  }
}
`,
  )

  writeFile(
    'src/app/api/facility/doctors/[doctorId]/route.ts',
    `import { NextRequest } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { ok, fromAppError, serverError, fromZodError } from '@/lib/api-response'
import { NotFoundError } from '@/core/errors'
import { requireFacilityProfile } from '@/lib/facility/require-facility-profile'

const PatchSchema = z.object({
  role: z.string().max(100).optional().nullable(),
  isActive: z.boolean().optional(),
})

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ doctorId: string }> },
) {
  try {
    const auth = await requireFacilityProfile()
    if (!auth.success) return fromAppError(auth.error)

    const { doctorId } = await params
    const existing = await prisma.doctorFacility.findUnique({
      where: { doctorId_facilityId: { doctorId, facilityId: auth.facilityId } },
    })
    if (!existing) return fromAppError(new NotFoundError('الطبيب غير مرتبط بالمنشأة'))

    const parsed = PatchSchema.safeParse(await req.json())
    if (!parsed.success) return fromZodError(parsed.error)

    const updated = await prisma.doctorFacility.update({
      where: { id: existing.id },
      data: {
        ...(parsed.data.role !== undefined && { role: parsed.data.role || null }),
        ...(parsed.data.isActive !== undefined && { isActive: parsed.data.isActive }),
      },
    })

    return ok({
      doctorId: updated.doctorId,
      role: updated.role,
      isActive: updated.isActive,
    })
  } catch (err) {
    console.error('[PATCH /api/facility/doctors/[doctorId]]', err)
    return serverError()
  }
}

export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ doctorId: string }> },
) {
  try {
    const auth = await requireFacilityProfile()
    if (!auth.success) return fromAppError(auth.error)

    const { doctorId } = await params
    const existing = await prisma.doctorFacility.findUnique({
      where: { doctorId_facilityId: { doctorId, facilityId: auth.facilityId } },
    })
    if (!existing) return fromAppError(new NotFoundError('الطبيب غير مرتبط بالمنشأة'))

    await prisma.$transaction([
      prisma.departmentDoctorAssignment.deleteMany({
        where: {
          doctorId,
          department: { facilityId: auth.facilityId },
        },
      }),
      prisma.doctorFacility.delete({ where: { id: existing.id } }),
    ])

    return ok({ deleted: true })
  } catch (err) {
    console.error('[DELETE /api/facility/doctors/[doctorId]]', err)
    return serverError()
  }
}
`,
  )

  writeFile(
    'src/app/api/facility/reviews/route.ts',
    `import { prisma } from '@/lib/prisma'
import { ok, fromAppError, serverError } from '@/lib/api-response'
import { requireFacilityProfile } from '@/lib/facility/require-facility-profile'

export async function GET() {
  try {
    const auth = await requireFacilityProfile()
    if (!auth.success) return fromAppError(auth.error)

    const [facility, reviews] = await Promise.all([
      prisma.facilityProfile.findUnique({
        where: { id: auth.facilityId },
        select: { averageRating: true, totalReviews: true },
      }),
      prisma.review.findMany({
        where: { facilityId: auth.facilityId, isVisible: true, deletedAt: null },
        orderBy: { createdAt: 'desc' },
        take: 50,
        include: {
          client: {
            select: {
              piUsername: true,
              clientProfile: { select: { firstName: true, lastName: true } },
            },
          },
          doctor: {
            select: { firstName: true, lastName: true },
          },
        },
      }),
    ])

    return ok({
      averageRating: Number(facility?.averageRating ?? 0),
      totalReviews: facility?.totalReviews ?? 0,
      reviews: reviews.map((r) => ({
        id: r.id,
        rating: r.rating,
        comment: r.comment,
        createdAt: r.createdAt.toISOString(),
        clientName: r.client.clientProfile
          ? \`\${r.client.clientProfile.firstName} \${r.client.clientProfile.lastName}\`
          : r.client.piUsername
            ? \`@\${r.client.piUsername}\`
            : 'Patient',
        doctorName: r.doctor ? \`د. \${r.doctor.firstName} \${r.doctor.lastName}\` : null,
      })),
    })
  } catch (err) {
    console.error('[GET /api/facility/reviews]', err)
    return serverError()
  }
}
`,
  )

  // ---------------------------------------------------------------------------
  // 3. New & Upgraded Facility Dashboard Pages
  // ---------------------------------------------------------------------------
  writeFile(
    'src/app/dashboard/facility/availability/page.tsx',
    `'use client'

import { useState, useEffect, useCallback } from 'react'
import { useSession } from 'next-auth/react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import DashboardShell from '@/components/dashboard/DashboardShell'

const DAY_KEYS = [
  'SUNDAY',
  'MONDAY',
  'TUESDAY',
  'WEDNESDAY',
  'THURSDAY',
  'FRIDAY',
  'SATURDAY',
] as const

interface SlotItem {
  day: string
  startTime: string
  endTime: string
  slotMinutes: number
  isActive: boolean
}

const DEFAULT_SLOTS: SlotItem[] = DAY_KEYS.map((d) => ({
  day: d,
  startTime: '08:00',
  endTime: '20:00',
  slotMinutes: 30,
  isActive: ['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY'].includes(d),
}))

export default function FacilityAvailabilityPage() {
  const { data: session, status } = useSession()
  const router = useRouter()
  const t = useTranslations()
  const tf = useTranslations('dashboard.facility')
  const tdoc = useTranslations('dashboard.doctor')
  const tdays = useTranslations('dashboard.days')

  const [slots, setSlots] = useState<SlotItem[]>(DEFAULT_SLOTS)
  const [isLoading, setIsLoading] = useState(true)
  const [isSaving, setIsSaving] = useState(false)
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null)

  const fetchAvailability = useCallback(async () => {
    try {
      const res = await fetch('/api/facility/availability')
      const data = await res.json()
      if (Array.isArray(data.data) && data.data.length > 0) {
        setSlots(
          DAY_KEYS.map((d) => {
            const saved = data.data.find((s: SlotItem) => s.day === d)
            return saved
              ? {
                  day: d,
                  startTime: saved.startTime,
                  endTime: saved.endTime,
                  slotMinutes: saved.slotMinutes,
                  isActive: saved.isActive,
                }
              : {
                  day: d,
                  startTime: '08:00',
                  endTime: '20:00',
                  slotMinutes: 30,
                  isActive: false,
                }
          }),
        )
      }
    } catch {
      /* keep defaults */
    } finally {
      setIsLoading(false)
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
    if (session) void fetchAvailability()
  }, [session, status, router, fetchAvailability])

  const toggle = (day: string) =>
    setSlots((p) => p.map((s) => (s.day === day ? { ...s, isActive: !s.isActive } : s)))

  const update = (day: string, field: keyof SlotItem, value: string | number) =>
    setSlots((p) => p.map((s) => (s.day === day ? { ...s, [field]: value } : s)))

  async function handleSave() {
    setIsSaving(true)
    setMessage(null)
    try {
      const res = await fetch('/api/facility/availability', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(slots.filter((s) => s.isActive)),
      })
      const data = await res.json()
      if (data.data?.error || !res.ok) {
        setMessage({
          type: 'error',
          text: data.data?.message ?? data.error?.message ?? t('common.error'),
        })
      } else {
        setMessage({ type: 'success', text: tf('availability_saved') })
      }
    } catch {
      setMessage({ type: 'error', text: t('common.error') })
    } finally {
      setIsSaving(false)
      setTimeout(() => setMessage(null), 3500)
    }
  }

  return (
    <DashboardShell>
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-10">
        <div className="flex flex-wrap items-start justify-between gap-4 mb-6">
          <div>
            <Link href="/dashboard/facility/overview" className="text-slate-400 hover:text-white text-sm">
              ← {tf('overview_title')}
            </Link>
            <h1 className="text-2xl font-bold text-white mt-2">{tf('availability_title')}</h1>
            <p className="text-slate-400 text-sm mt-1">{tf('availability_subtitle')}</p>
          </div>
          <div className="text-sm text-slate-400 pt-6">
            {tdoc('active_days', { count: slots.filter((s) => s.isActive).length })}
          </div>
        </div>

        {isLoading ? (
          <div className="flex justify-center py-20">
            <div className="animate-spin w-8 h-8 border-2 border-teal-500 border-t-transparent rounded-full" />
          </div>
        ) : (
          <>
            <div className="space-y-3 mb-6">
              {DAY_KEYS.map((d) => {
                const slot = slots.find((s) => s.day === d)!
                return (
                  <div
                    key={d}
                    className={\`bg-white/[0.03] border rounded-2xl p-4 transition-all \${
                      slot.isActive ? 'border-teal-500/25' : 'border-white/[0.06] opacity-60'
                    }\`}
                  >
                    <div className="flex flex-wrap items-center gap-4">
                      <button
                        type="button"
                        onClick={() => toggle(d)}
                        className={\`w-12 h-6 rounded-full relative transition-all flex-shrink-0 \${
                          slot.isActive ? 'bg-teal-500' : 'bg-white/10'
                        }\`}
                      >
                        <div
                          className={\`w-4 h-4 bg-white rounded-full absolute top-1 transition-all \${
                            slot.isActive ? 'right-1' : 'left-1'
                          }\`}
                        />
                      </button>

                      <span className="text-white font-medium w-24 text-sm">{tdays(d)}</span>

                      {slot.isActive && (
                        <div className="flex flex-wrap items-center gap-3 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="text-slate-400 text-xs">{tdoc('from')}</span>
                            <input
                              type="time"
                              value={slot.startTime}
                              onChange={(e) => update(d, 'startTime', e.target.value)}
                              className="bg-white/5 border border-white/10 rounded-lg px-2.5 py-1.5 text-white text-xs focus:outline-none focus:border-teal-500/50"
                              dir="ltr"
                            />
                          </div>
                          <div className="flex items-center gap-1.5">
                            <span className="text-slate-400 text-xs">{tdoc('to')}</span>
                            <input
                              type="time"
                              value={slot.endTime}
                              onChange={(e) => update(d, 'endTime', e.target.value)}
                              className="bg-white/5 border border-white/10 rounded-lg px-2.5 py-1.5 text-white text-xs focus:outline-none focus:border-teal-500/50"
                              dir="ltr"
                            />
                          </div>
                          <select
                            value={slot.slotMinutes}
                            onChange={(e) => update(d, 'slotMinutes', Number(e.target.value))}
                            className="bg-white/5 border border-white/10 rounded-lg px-2.5 py-1.5 text-white text-xs focus:outline-none"
                          >
                            {[15, 20, 30, 45, 60].map((m) => (
                              <option key={m} value={m} className="bg-slate-900">
                                {m} {tdoc('min_short')}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>

            {message && (
              <div
                className={\`mb-4 px-4 py-3 rounded-xl text-sm border \${
                  message.type === 'success'
                    ? 'bg-emerald-500/10 border-emerald-500/20 text-emerald-400'
                    : 'bg-red-500/10 border-red-500/20 text-red-400'
                }\`}
              >
                {message.text}
              </div>
            )}

            <button
              type="button"
              onClick={() => void handleSave()}
              disabled={isSaving}
              className="w-full py-3.5 bg-gradient-to-r from-teal-500 to-emerald-600 hover:from-teal-400 hover:to-emerald-500 disabled:opacity-50 text-white font-semibold rounded-xl transition-all"
            >
              {isSaving ? t('common.loading') : tf('save_availability')}
            </button>
          </>
        )}
      </div>
    </DashboardShell>
  )
}
`,
  )

  writeFile(
    'src/app/dashboard/facility/reviews/page.tsx',
    `'use client'

import { useState, useEffect, useCallback } from 'react'
import { useSession } from 'next-auth/react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import DashboardShell from '@/components/dashboard/DashboardShell'
import { useAppLocale } from '@/hooks/useAppLocale'

interface FacilityReview {
  id: string
  rating: number
  comment: string | null
  createdAt: string
  clientName: string
  doctorName: string | null
}

export default function FacilityReviewsPage() {
  const { data: session, status } = useSession()
  const router = useRouter()
  const tf = useTranslations('dashboard.facility')
  const { dateLocale } = useAppLocale()

  const [averageRating, setAverageRating] = useState(0)
  const [totalReviews, setTotalReviews] = useState(0)
  const [reviews, setReviews] = useState<FacilityReview[]>([])
  const [loading, setLoading] = useState(true)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch('/api/facility/reviews')
      const data = await res.json()
      if (data.data) {
        setAverageRating(Number(data.data.averageRating ?? 0))
        setTotalReviews(Number(data.data.totalReviews ?? 0))
        setReviews(data.data.reviews ?? [])
      }
    } finally {
      setLoading(false)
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
    if (session) void load()
  }, [session, status, router, load])

  return (
    <DashboardShell>
      <div className="max-w-4xl mx-auto px-4 sm:px-6 py-10">
        <div className="mb-8">
          <Link href="/dashboard/facility/overview" className="text-slate-400 hover:text-white text-sm">
            ← {tf('overview_title')}
          </Link>
          <h1 className="text-2xl font-bold text-white mt-2">{tf('reviews_title')}</h1>
          <p className="text-slate-400 text-sm mt-1">{tf('reviews_subtitle')}</p>
        </div>

        {loading ? (
          <div className="flex justify-center py-20">
            <div className="animate-spin w-8 h-8 border-2 border-teal-500 border-t-transparent rounded-full" />
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-4 mb-8">
              <div className="bg-amber-500/10 border border-amber-500/20 rounded-2xl p-5">
                <p className="text-3xl font-bold text-amber-400">⭐ {averageRating.toFixed(1)}</p>
                <p className="text-slate-400 text-sm mt-1">{tf('stat_rating')}</p>
              </div>
              <div className="bg-white/[0.03] border border-white/[0.08] rounded-2xl p-5">
                <p className="text-3xl font-bold text-white">{totalReviews}</p>
                <p className="text-slate-400 text-sm mt-1">{tf('reviews_count_label')}</p>
              </div>
            </div>

            {reviews.length === 0 ? (
              <div className="text-center py-16 bg-white/[0.03] border border-white/[0.08] rounded-2xl">
                <div className="text-4xl mb-3">⭐</div>
                <p className="text-slate-400">{tf('reviews_empty')}</p>
              </div>
            ) : (
              <div className="space-y-3">
                {reviews.map((r) => (
                  <div
                    key={r.id}
                    className="bg-white/[0.03] border border-white/[0.08] rounded-2xl p-5"
                  >
                    <div className="flex items-center justify-between gap-3 mb-2">
                      <div>
                        <p className="text-white font-semibold text-sm">{r.clientName}</p>
                        {r.doctorName && (
                          <p className="text-emerald-400 text-xs mt-0.5">{r.doctorName}</p>
                        )}
                      </div>
                      <div className="text-amber-400 text-sm font-semibold">
                        {'★'.repeat(r.rating)}
                        <span className="text-slate-600">{'★'.repeat(Math.max(0, 5 - r.rating))}</span>
                      </div>
                    </div>
                    {r.comment && <p className="text-slate-300 text-sm mt-2">{r.comment}</p>}
                    <p className="text-slate-500 text-xs mt-2">
                      {new Date(r.createdAt).toLocaleDateString(dateLocale, {
                        year: 'numeric',
                        month: 'short',
                        day: 'numeric',
                      })}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </DashboardShell>
  )
}
`,
  )

  writeFile(
    'src/app/dashboard/facility/doctors/page.tsx',
    `'use client'

import { useState, useEffect, useCallback } from 'react'
import { useSession } from 'next-auth/react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import Link from 'next/link'
import DashboardShell from '@/components/dashboard/DashboardShell'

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
      const res = await fetch(\`/api/facility/doctors/search?q=\${encodeURIComponent(q)}\`)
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
        setFeedback({ type: 'error', text: data.data?.message ?? tf('doctors_link_error') })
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
    const res = await fetch(\`/api/facility/doctors/\${doc.doctorId}\`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ isActive: !doc.isActive }),
    })
    if (res.ok) await loadDoctors()
  }

  async function handleSaveRole(doctorId: string) {
    setSaving(true)
    try {
      const res = await fetch(\`/api/facility/doctors/\${doctorId}\`, {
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
    const res = await fetch(\`/api/facility/doctors/\${doctorId}\`, { method: 'DELETE' })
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
              ← {tf('overview_title')}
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
            className={\`mb-5 px-4 py-3 rounded-xl text-sm border \${
              feedback.type === 'success'
                ? 'bg-emerald-500/10 border-emerald-500/20 text-emerald-300'
                : 'bg-red-500/10 border-red-500/20 text-red-300'
            }\`}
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
                      <p className="text-white text-sm font-medium truncate">د. {r.fullName}</p>
                      <p className="text-emerald-400 text-xs truncate">
                        {r.specialization} · {r.city} · ⭐ {r.averageRating.toFixed(1)}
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
            <div className="text-5xl mb-4">👨‍⚕️</div>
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
                className={\`bg-white/[0.03] border rounded-2xl p-5 transition-all \${
                  d.isActive ? 'border-white/[0.08]' : 'border-white/[0.05] opacity-70'
                }\`}
              >
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-center gap-4 min-w-0">
                    <div className="w-12 h-12 rounded-xl bg-emerald-500/10 flex items-center justify-center text-emerald-400 font-bold text-lg flex-shrink-0">
                      {d.doctor.firstName[0]}
                    </div>
                    <div className="min-w-0">
                      <Link
                        href={\`/doctors/\${d.doctorId}\`}
                        className="font-semibold text-white hover:text-teal-300 transition-colors"
                      >
                        د. {d.doctor.firstName} {d.doctor.lastName}
                      </Link>
                      <p className="text-emerald-400 text-sm">
                        {d.doctor.specialization} · ⭐ {d.doctor.averageRating.toFixed(1)}
                      </p>
                      {d.role && <p className="text-slate-400 text-xs mt-0.5">{d.role}</p>}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleToggleActive(d)}
                      className={\`px-3 py-1.5 text-xs rounded-lg border \${
                        d.isActive
                          ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
                          : 'bg-slate-500/10 text-slate-400 border-slate-500/20'
                      }\`}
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
`,
  )

  writeFile(
    'src/app/dashboard/facility/departments/page.tsx',
    `'use client'

import { useState, useEffect, useCallback } from 'react'
import { useSession } from 'next-auth/react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import DashboardShell from '@/components/dashboard/DashboardShell'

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
      const res = await fetch(\`/api/facility/departments/\${id}\`, {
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
    await fetch(\`/api/facility/departments/\${id}\`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ isActive: !isActive }),
    })
    await load()
  }

  async function deleteDepartment(id: string) {
    const res = await fetch(\`/api/facility/departments/\${id}\`, { method: 'DELETE' })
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
              ← {tf('overview_title')}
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
                    className={\`w-9 h-9 rounded-lg border text-lg \${
                      form.icon === ic ? 'border-teal-500 bg-teal-500/20' : 'border-white/10 bg-white/5'
                    }\`}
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
            <p className="text-4xl mb-3">🏥</p>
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
                className={\`p-4 rounded-2xl border transition-all \${
                  d.isActive
                    ? 'bg-white/[0.03] border-white/[0.08]'
                    : 'bg-white/[0.02] border-white/[0.05] opacity-65'
                }\`}
              >
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="text-2xl">{d.icon ?? '🏥'}</span>
                    <div className="min-w-0">
                      <p className="text-white font-medium truncate">{d.name}</p>
                      <p className="text-slate-500 text-xs">
                        {d.floor ? \`\${tf('floor')}: \${d.floor} · \` : ''}
                        {d.phone ? \`📞 \${d.phone} · \` : ''}
                        {tf('doctors_count_short', { count: d.doctorsCount })} ·{' '}
                        {tf('shifts_count', { count: d.shiftsCount })}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 flex-shrink-0">
                    <Link
                      href={\`/dashboard/facility/department-doctors?department=\${d.id}\`}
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
                      className={\`px-3 py-1.5 rounded-lg text-xs font-medium border transition-all \${
                        d.isActive
                          ? 'border-teal-500/30 text-teal-400 bg-teal-500/10'
                          : 'border-white/10 text-slate-400 bg-white/5'
                      }\`}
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
`,
  )

  writeFile(
    'src/app/dashboard/facility/overview/page.tsx',
    `'use client'

import { useState, useEffect, useCallback } from 'react'
import { useSession } from 'next-auth/react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import DashboardShell from '@/components/dashboard/DashboardShell'
import Link from 'next/link'
import { useAppLocale } from '@/hooks/useAppLocale'

interface OverviewStats {
  facilityId: string
  name: string
  totalDoctors: number
  activeDoctors: number
  departmentsCount: number
  activeShiftsNow: number
  hasAvailability: boolean
  availabilityDaysCount: number
  totalAppointments: number
  pendingAppointments: number
  confirmedAppointments: number
  completedAppointments: number
  averageRating: number
  totalReviews: number
}

export default function FacilityOverviewPage() {
  const { data: session, status, update } = useSession()
  const router = useRouter()
  const tf = useTranslations('dashboard.facility')
  const ta = useTranslations('dashboard.admin')
  const td = useTranslations('dashboard')
  const { locale } = useAppLocale()
  const isAr = locale === 'ar'
  const isOwnerPreview = Boolean(session?.user?.isOwnerPreview)
  const [exitingPreview, setExitingPreview] = useState(false)
  const [stats, setStats] = useState<OverviewStats | null>(null)
  const [loading, setLoading] = useState(true)

  const fetchData = useCallback(async () => {
    try {
      const res = await fetch('/api/facility/overview', { cache: 'no-store' })
      const data = await res.json()
      if (res.ok && data.data) {
        setStats(data.data as OverviewStats)
      }
    } catch {
      /* ignore */
    } finally {
      setLoading(false)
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
    if (session) void fetchData()
  }, [session, status, router, fetchData])

  async function handleExitPreview() {
    setExitingPreview(true)
    try {
      const res = await fetch('/api/owner/preview-role', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: 'OWNER' }),
      })
      if (res.ok) {
        await update({ previewRole: 'OWNER' })
        router.push('/owner')
      }
    } finally {
      setExitingPreview(false)
    }
  }

  const statCards = stats
    ? [
        { label: tf('stat_doctors'), value: stats.totalDoctors, icon: '👨‍⚕️', color: 'text-blue-400' },
        { label: tf('stat_departments'), value: stats.departmentsCount, icon: '🏢', color: 'text-indigo-400' },
        { label: tf('stat_on_call_now'), value: stats.activeShiftsNow, icon: '🩺', color: 'text-rose-400' },
        { label: tf('stat_total_appointments'), value: stats.totalAppointments, icon: '📅', color: 'text-emerald-400' },
        { label: tf('stat_pending'), value: stats.pendingAppointments, icon: '⏳', color: 'text-amber-400' },
        { label: tf('stat_completed'), value: stats.completedAppointments, icon: '✅', color: 'text-teal-400' },
        { label: tf('stat_rating'), value: \`\${stats.averageRating.toFixed(1)} (\${stats.totalReviews})\`, icon: '⭐', color: 'text-yellow-400' },
      ]
    : []

  return (
    <DashboardShell>
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-10">
        {isOwnerPreview && (
          <div className="mb-6 rounded-2xl p-4 sm:p-5 bg-gradient-to-r from-indigo-500/15 via-purple-500/10 to-teal-500/10 border border-indigo-400/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <p className="text-indigo-200 font-semibold text-sm">
                👑 {isAr ? 'أنت تتصفح المنصة الآن بوضع معاينة المنشأة (خاص بالمالك)' : 'Owner Facility-Preview Mode Active'}
              </p>
              <p className="text-slate-300 text-xs mt-1">
                {isAr
                  ? 'يمكنك تجربة الأقسام، الأطباء، المناوبات، وإعدادات المنشأة والعودة للوحة المالك في أي وقت.'
                  : 'Test departments, staff, on-call shifts, and settings safely, then return to Owner Panel anytime.'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleExitPreview()}
              disabled={exitingPreview}
              className="px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-semibold disabled:opacity-50 transition-all self-start sm:self-auto"
            >
              {exitingPreview
                ? isAr
                  ? 'جاري العودة...'
                  : 'Returning...'
                : isAr
                  ? '👑 العودة للوحة المالك'
                  : '👑 Return to Owner Panel'}
            </button>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-4 mb-8">
          <div>
            <h1 className="text-2xl font-bold text-white">{tf('overview_title')}</h1>
            <p className="text-slate-400 text-sm mt-1">
              {stats?.name ? \`\${stats.name} — \` : ''}
              {tf('overview_subtitle')}
            </p>
          </div>
          {stats?.facilityId && (
            <Link
              href={\`/facilities/\${stats.facilityId}\`}
              className="px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-teal-400 text-xs font-medium"
            >
              {tf('settings_view_public')} →
            </Link>
          )}
        </div>

        {loading ? (
          <div className="flex justify-center py-20">
            <div className="animate-spin w-8 h-8 border-2 border-teal-500 border-t-transparent rounded-full" />
          </div>
        ) : (
          <>
            {stats && !stats.hasAvailability && (
              <div className="mb-6 rounded-2xl p-4 bg-amber-500/10 border border-amber-500/25 flex flex-wrap items-center justify-between gap-3">
                <p className="text-amber-300 text-sm">⏰ {tf('overview_setup_availability_hint')}</p>
                <Link
                  href="/dashboard/facility/availability"
                  className="px-4 py-2 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 text-xs font-semibold"
                >
                  {tf('availability_title')} →
                </Link>
              </div>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mb-8">
              {statCards.map((s) => (
                <div key={s.label} className="bg-white/[0.03] border border-white/[0.08] rounded-2xl p-5">
                  <div className="text-2xl mb-2">{s.icon}</div>
                  <p className={\`text-2xl font-bold \${s.color}\`}>{s.value}</p>
                  <p className="text-slate-400 text-sm mt-1">{s.label}</p>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Link
                href="/dashboard/facility/availability"
                className="bg-white/[0.03] border border-white/[0.08] hover:border-white/20 rounded-2xl p-5 flex items-center gap-4 transition-all group"
              >
                <div className="w-12 h-12 rounded-xl bg-teal-500/20 flex items-center justify-center text-2xl group-hover:scale-110 transition-transform">
                  ⏰
                </div>
                <div>
                  <p className="text-white font-medium">{tf('availability_title')}</p>
                  <p className="text-slate-400 text-sm">{tf('availability_subtitle')}</p>
                </div>
              </Link>

              <Link
                href="/dashboard/facility/departments"
                className="bg-white/[0.03] border border-white/[0.08] hover:border-white/20 rounded-2xl p-5 flex items-center gap-4 transition-all group"
              >
                <div className="w-12 h-12 rounded-xl bg-amber-500/20 flex items-center justify-center text-2xl group-hover:scale-110 transition-transform">
                  🏢
                </div>
                <div>
                  <p className="text-white font-medium">{tf('departments_title')}</p>
                  <p className="text-slate-400 text-sm">{tf('departments_subtitle')}</p>
                </div>
              </Link>

              <Link
                href="/dashboard/facility/on-call"
                className="bg-white/[0.03] border border-white/[0.08] hover:border-white/20 rounded-2xl p-5 flex items-center gap-4 transition-all group"
              >
                <div className="w-12 h-12 rounded-xl bg-rose-500/20 flex items-center justify-center text-2xl group-hover:scale-110 transition-transform">
                  📅
                </div>
                <div>
                  <p className="text-white font-medium">{tf('on_call_title')}</p>
                  <p className="text-slate-400 text-sm">{tf('on_call_subtitle')}</p>
                </div>
              </Link>

              <Link
                href="/dashboard/facility/department-doctors"
                className="bg-white/[0.03] border border-white/[0.08] hover:border-white/20 rounded-2xl p-5 flex items-center gap-4 transition-all group"
              >
                <div className="w-12 h-12 rounded-xl bg-cyan-500/20 flex items-center justify-center text-2xl group-hover:scale-110 transition-transform">
                  👨‍⚕️
                </div>
                <div>
                  <p className="text-white font-medium">{tf('dept_doctors_title')}</p>
                  <p className="text-slate-400 text-sm">{tf('dept_doctors_subtitle')}</p>
                </div>
              </Link>

              <Link
                href="/dashboard/facility/doctors"
                className="bg-white/[0.03] border border-white/[0.08] hover:border-white/20 rounded-2xl p-5 flex items-center gap-4 transition-all group"
              >
                <div className="w-12 h-12 rounded-xl bg-blue-500/20 flex items-center justify-center text-2xl group-hover:scale-110 transition-transform">
                  🩺
                </div>
                <div>
                  <p className="text-white font-medium">{td('manage_doctors')}</p>
                  <p className="text-slate-400 text-sm">{ta('manage_doctors_desc')}</p>
                </div>
              </Link>

              <Link
                href="/dashboard/facility/appointments"
                className="bg-white/[0.03] border border-white/[0.08] hover:border-white/20 rounded-2xl p-5 flex items-center gap-4 transition-all group"
              >
                <div className="w-12 h-12 rounded-xl bg-emerald-500/20 flex items-center justify-center text-2xl group-hover:scale-110 transition-transform">
                  📋
                </div>
                <div>
                  <p className="text-white font-medium">{tf('appointments_title')}</p>
                  <p className="text-slate-400 text-sm">{ta('appointments_desc')}</p>
                </div>
              </Link>

              <Link
                href="/dashboard/facility/reviews"
                className="bg-white/[0.03] border border-white/[0.08] hover:border-white/20 rounded-2xl p-5 flex items-center gap-4 transition-all group"
              >
                <div className="w-12 h-12 rounded-xl bg-yellow-500/20 flex items-center justify-center text-2xl group-hover:scale-110 transition-transform">
                  ⭐
                </div>
                <div>
                  <p className="text-white font-medium">{tf('reviews_title')}</p>
                  <p className="text-slate-400 text-sm">{tf('reviews_subtitle')}</p>
                </div>
              </Link>

              <Link
                href="/dashboard/facility/settings"
                className="bg-white/[0.03] border border-white/[0.08] hover:border-white/20 rounded-2xl p-5 flex items-center gap-4 transition-all group"
              >
                <div className="w-12 h-12 rounded-xl bg-violet-500/20 flex items-center justify-center text-2xl group-hover:scale-110 transition-transform">
                  ⚙️
                </div>
                <div>
                  <p className="text-white font-medium">{tf('settings_title')}</p>
                  <p className="text-slate-400 text-sm">{tf('settings_subtitle')}</p>
                </div>
              </Link>
            </div>
          </>
        )}
      </div>
    </DashboardShell>
  )
}
`,
  )

  // ---------------------------------------------------------------------------
  // 4. Existing API Patches
  // ---------------------------------------------------------------------------
  patchFile('src/app/api/facility/doctors/route.ts', (src) => {
    let out = src
    if (!out.includes('yearsOfExperience: true')) {
      out = out.replace(
        `            avatarUrl: true,\n            approvalStatus: true,`,
        `            avatarUrl: true,\n            city: true,\n            yearsOfExperience: true,\n            approvalStatus: true,`,
      )
      out = out.replace(
        `        avatarUrl: d.doctor.avatarUrl,\n        approvalStatus: d.doctor.approvalStatus,`,
        `        avatarUrl: d.doctor.avatarUrl,\n        city: d.doctor.city,\n        yearsOfExperience: d.doctor.yearsOfExperience,\n        approvalStatus: d.doctor.approvalStatus,`,
      )
    }
    return out
  })

  patchFile('src/app/api/facility/on-call/[id]/route.ts', (src) => {
    if (src.includes('export async function PATCH')) return src
    return `import { NextRequest } from 'next/server'
import { z } from 'zod'
import { OnCallShiftType } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { ok, fromAppError, serverError, fromZodError } from '@/lib/api-response'
import { NotFoundError } from '@/core/errors'
import { requireFacilityProfile } from '@/lib/facility/require-facility-profile'

const PatchSchema = z.object({
  isPublished: z.boolean().optional(),
  notes: z.string().max(500).optional().nullable(),
  shiftType: z.nativeEnum(OnCallShiftType).optional(),
})

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const auth = await requireFacilityProfile()
    if (!auth.success) return fromAppError(auth.error)

    const { id } = await params
    const shift = await prisma.onCallShift.findFirst({
      where: { id, facilityId: auth.facilityId },
    })
    if (!shift) return fromAppError(new NotFoundError('المناوبة غير موجودة'))

    const parsed = PatchSchema.safeParse(await req.json())
    if (!parsed.success) return fromZodError(parsed.error)

    const updated = await prisma.onCallShift.update({
      where: { id },
      data: {
        ...(parsed.data.isPublished !== undefined && { isPublished: parsed.data.isPublished }),
        ...(parsed.data.notes !== undefined && { notes: parsed.data.notes }),
        ...(parsed.data.shiftType !== undefined && { shiftType: parsed.data.shiftType }),
      },
    })

    return ok({ id: updated.id, isPublished: updated.isPublished })
  } catch (err) {
    console.error('[PATCH /api/facility/on-call/[id]]', err)
    return serverError()
  }
}

export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const auth = await requireFacilityProfile()
    if (!auth.success) return fromAppError(auth.error)

    const { id } = await params
    const shift = await prisma.onCallShift.findFirst({
      where: { id, facilityId: auth.facilityId },
    })
    if (!shift) return fromAppError(new NotFoundError('المناوبة غير موجودة'))

    await prisma.onCallShift.delete({ where: { id } })
    return ok({ deleted: true })
  } catch (err) {
    console.error('[DELETE /api/facility/on-call/[id]]', err)
    return serverError()
  }
}
`
  })

  patchFile('src/app/api/facility/profile/route.ts', (src) => {
    let out = src
    if (!out.includes('licenseExpiryDate')) {
      out = out.replace(
        `  country: z.string().length(2).optional(),\n})`,
        `  country: z.string().length(2).optional(),\n  licenseExpiryDate: z.string().optional().nullable(),\n})`,
      )
      out = out.replace(
        `        approvalStatus: true,\n        averageRating: true,`,
        `        licenseNumber: true,\n        licenseExpiryDate: true,\n        approvalStatus: true,\n        approvalNotes: true,\n        averageRating: true,`,
      )
      out = out.replace(
        `        ...(data.country !== undefined && { country: data.country }),\n      },`,
        `        ...(data.country !== undefined && { country: data.country }),\n        ...(data.licenseExpiryDate !== undefined && {\n          licenseExpiryDate: data.licenseExpiryDate ? new Date(data.licenseExpiryDate) : null,\n        }),\n      },`,
      )
      out = out.replace(
        `        country: true,\n      },`,
        `        country: true,\n        licenseExpiryDate: true,\n      },`,
      )
    }
    return out
  })

  patchFile('src/app/api/onboarding/facility/route.ts', (src) => {
    let out = src
    if (!out.includes('licenseExpiryDate')) {
      out = out.replace(
        `  description:   z.string().optional(),\n})`,
        `  description:   z.string().optional(),\n  licenseExpiryDate: z.string().optional(),\n})`,
      )
      out = out.replace(
        `        description:   data.description,\n      },`,
        `        description:   data.description,\n        licenseExpiryDate: data.licenseExpiryDate ? new Date(data.licenseExpiryDate) : null,\n      },`,
      )
      out = out.replace(
        `        approvalStatus: ApprovalStatus.PENDING,\n        country:        data.country,`,
        `        approvalStatus: ApprovalStatus.PENDING,\n        country:        data.country,\n        licenseExpiryDate: data.licenseExpiryDate ? new Date(data.licenseExpiryDate) : null,`,
      )
    }
    return out
  })

  patchFile('src/app/api/admin/facilities/[id]/documents/route.ts', (src) => {
    if (src.includes('licenseExpiryDate')) return src
    return src.replace(
      `        licenseNumber: facility.licenseNumber,\n`,
      `        licenseNumber: facility.licenseNumber,\n        licenseExpiryDate: facility.licenseExpiryDate,\n`,
    )
  })

  patchFile('src/app/api/admin/facilities/[id]/approve/route.ts', (src) => {
    if (src.includes('FACILITY_APPROVED')) return src
    return src.replace(
      `    await prisma.facilityProfile.update({
      where: { id },
      data: {
        approvalStatus: action === 'approve' ? ApprovalStatus.APPROVED : ApprovalStatus.REJECTED,
        approvedBy: auth.context.userId,
        approvedAt: action === 'approve' ? new Date() : undefined,
        approvalNotes: notes ?? null,
        updatedAt: new Date(),
      },
    })

    return ok({ message: action === 'approve' ? 'تمت الموافقة بنجاح' : 'تم رفض الطلب' })`,
      `    const facility = await prisma.facilityProfile.update({
      where: { id },
      data: {
        approvalStatus: action === 'approve' ? ApprovalStatus.APPROVED : ApprovalStatus.REJECTED,
        approvedBy: auth.context.userId,
        approvedAt: action === 'approve' ? new Date() : undefined,
        approvalNotes: notes ?? null,
        updatedAt: new Date(),
      },
      select: { userId: true, name: true },
    })

    await prisma.notification
      .create({
        data: {
          userId: facility.userId,
          title:
            action === 'approve'
              ? '🎉 تمت الموافقة على منشأتك'
              : '❌ تم رفض طلب المنشأة',
          body:
            action === 'approve'
              ? \`تهانينا! تم اعتماد منشأة "\${facility.name}". يمكنك الآن ضبط أوقات العمل والأقسام وإدارة الأطباء.\`
              : \`تم رفض طلب اعتماد منشأة "\${facility.name}".\${notes ? ' السبب: ' + notes : ''}\`,
          type: action === 'approve' ? 'FACILITY_APPROVED' : 'FACILITY_REJECTED',
          data: { facilityId: id, notes: notes ?? null },
        },
      })
      .catch(() => {})

    return ok({ message: action === 'approve' ? 'تمت الموافقة بنجاح' : 'تم رفض الطلب' })`,
    )
  })

  patchFile('src/app/api/owner/preview-sample/route.ts', (src) => {
    if (src.includes('DEFAULT_HOSPITAL_DEPARTMENTS')) return src
    let out = src.replace(
      `import { ApprovalStatus, AppointmentStatus, AppointmentType, RecordType, Role } from '@prisma/client'`,
      `import { NextRequest } from 'next/server'\nimport { ApprovalStatus, AppointmentStatus, AppointmentType, RecordType, Role } from '@prisma/client'\nimport { DEFAULT_HOSPITAL_DEPARTMENTS } from '@/lib/facility/department-catalog'`,
    )
    out = out.replace(
      `export async function POST() {`,
      `export async function POST(req: NextRequest) {`,
    )
    out = out.replace(
      `    if (!dbUser || !dbUser.isActive || dbUser.role !== Role.OWNER) {
      return forbidden('إنشاء بيانات المعاينة متاح للمالك فقط')
    }`,
      `    if (!dbUser || !dbUser.isActive || dbUser.role !== Role.OWNER) {
      return forbidden('إنشاء بيانات المعاينة متاح للمالك فقط')
    }

    const body = await req.json().catch(() => ({}))
    if (body?.mode === 'facility') {
      const fac = await prisma.facilityProfile.findUnique({
        where: { userId: dbUser.id },
        select: { id: true },
      })
      if (fac) {
        const existingDepts = await prisma.facilityDepartment.count({ where: { facilityId: fac.id } })
        if (existingDepts === 0) {
          await prisma.facilityDepartment.createMany({
            data: DEFAULT_HOSPITAL_DEPARTMENTS.slice(0, 6).map((t) => ({
              facilityId: fac.id,
              code: t.code,
              name: t.name,
              nameEn: t.nameEn,
              icon: t.icon,
              sortOrder: t.sortOrder,
              isActive: true,
            })),
          })
        }
        return ok({ facilityId: fac.id, departmentsReady: true })
      }
    }`,
    )
    return out
  })

  // ---------------------------------------------------------------------------
  // 5. Facility Reviews, Notifications & Routing
  // ---------------------------------------------------------------------------
  patchFile('src/lib/reviews/paths.ts', (src) => {
    if (src.includes('apt.facilityId')) return src
    return src.replace(
      `export function isReviewPending(apt: {
  status: string
  doctorId?: string | null
  hasReview?: boolean
}): boolean {
  return apt.status === 'COMPLETED' && !!apt.doctorId && !apt.hasReview
}`,
      `export function isReviewPending(apt: {
  status: string
  doctorId?: string | null
  facilityId?: string | null
  hasReview?: boolean
}): boolean {
  return apt.status === 'COMPLETED' && !!(apt.doctorId || apt.facilityId) && !apt.hasReview
}`,
    )
  })

  patchFile('src/lib/reviews/notifications.ts', (src) => {
    let out = src
    if (!out.includes('apt.facilityId')) {
      out = out.replace(
        `      doctor: { select: { firstName: true, lastName: true } },
    },
  })
  if (!apt || apt.status !== 'COMPLETED' || !apt.doctorId || apt.review) return

  const doctorName = apt.doctor
    ? \`د. \${apt.doctor.firstName} \${apt.doctor.lastName}\`
    : 'طبيبك'
  await createNotification(
    apt.clientId,
    '⭐ قيّم تجربتك',
    \`اكتمل موعدك مع \${doctorName} (\${formatAppointmentWhen(apt.scheduledAt)}). ساعد الآخرين بتقييمك.\`,
    'REVIEW_REQUESTED',
    { appointmentId, doctorId: apt.doctorId, ratingPath: appointmentRatingPath(appointmentId) },
  )`,
        `      doctor: { select: { firstName: true, lastName: true } },
      facility: { select: { name: true } },
    },
  })
  if (!apt || apt.status !== 'COMPLETED' || (!apt.doctorId && !apt.facilityId) || apt.review) return

  const targetName = apt.doctor
    ? \`د. \${apt.doctor.firstName} \${apt.doctor.lastName}\`
    : (apt.facility?.name ?? 'المنشأة الطبية')
  await createNotification(
    apt.clientId,
    '⭐ قيّم تجربتك',
    \`اكتمل موعدك مع \${targetName} (\${formatAppointmentWhen(apt.scheduledAt)}). ساعد الآخرين بتقييمك.\`,
    'REVIEW_REQUESTED',
    {
      appointmentId,
      doctorId: apt.doctorId,
      facilityId: apt.facilityId,
      ratingPath: appointmentRatingPath(appointmentId),
    },
  )`,
      )
    }
    if (!out.includes('review.facility?.userId')) {
      out = out.replace(
        `      doctor: { select: { userId: true, firstName: true, lastName: true } },
      client: { select: { email: true } },
    },
  })
  if (!review?.doctor?.userId) return

  const clientLabel = review.client?.email ?? 'مريض'
  await createNotification(
    review.doctor.userId,
    '⭐ تقييم جديد',
    \`\${clientLabel} قيّمك \${review.rating}/5.\`,
    'REVIEW_RECEIVED',
    { reviewId, rating: review.rating, appointmentId: review.appointmentId, instantConsultId: review.instantConsultId },
  )`,
        `      doctor: { select: { userId: true, firstName: true, lastName: true } },
      facility: { select: { userId: true, name: true } },
      client: { select: { email: true } },
    },
  })
  if (!review) return

  const clientLabel = review.client?.email ?? 'مريض'
  const payload = {
    reviewId,
    rating: review.rating,
    appointmentId: review.appointmentId,
    instantConsultId: review.instantConsultId,
  }
  if (review.doctor?.userId) {
    await createNotification(
      review.doctor.userId,
      '⭐ تقييم جديد',
      \`\${clientLabel} قيّمك \${review.rating}/5.\`,
      'REVIEW_RECEIVED',
      payload,
    )
  } else if (review.facility?.userId) {
    await createNotification(
      review.facility.userId,
      '⭐ تقييم جديد للمنشأة',
      \`\${clientLabel} قيّم منشأة \${review.facility.name} بـ \${review.rating}/5.\`,
      'REVIEW_RECEIVED',
      payload,
    )
  }`,
      )
    }
    return out
  })

  patchFile('src/app/api/reviews/route.ts', (src) => {
    if (src.includes('createFacilityReview')) return src
    let out = src.replace(
      `import { createDoctorReview } from '@/lib/reviews/create-review'`,
      `import { createDoctorReview } from '@/lib/reviews/create-review'\nimport { createFacilityReview } from '@/lib/reviews/create-facility-review'`,
    )
    out = out.replace(
      `const AppointmentReviewSchema = z.object({
  doctorId:      z.string().uuid(),
  appointmentId: z.string().uuid(),
  rating:        z.number().int().min(1).max(5),
  comment:       z.string().max(1000).optional(),
})`,
      `const AppointmentReviewSchema = z.object({
  doctorId:      z.string().uuid().optional(),
  facilityId:    z.string().uuid().optional(),
  appointmentId: z.string().uuid(),
  rating:        z.number().int().min(1).max(5),
  comment:       z.string().max(1000).optional(),
}).refine((v) => Boolean(v.doctorId || v.facilityId), {
  message: 'يجب تحديد الطبيب أو المنشأة',
})`,
    )
    out = out.replace(
      `    const result = 'appointmentId' in parsed.data
      ? await createDoctorReview({
          clientUserId:  auth.context.userId,
          doctorId:      parsed.data.doctorId,
          appointmentId: parsed.data.appointmentId,
          rating:        parsed.data.rating,
          comment:       parsed.data.comment,
        })`,
      `    const result = 'appointmentId' in parsed.data
      ? parsed.data.doctorId
        ? await createDoctorReview({
            clientUserId:  auth.context.userId,
            doctorId:      parsed.data.doctorId,
            appointmentId: parsed.data.appointmentId,
            rating:        parsed.data.rating,
            comment:       parsed.data.comment,
          })
        : await createFacilityReview({
            clientUserId:  auth.context.userId,
            facilityId:    parsed.data.facilityId!,
            appointmentId: parsed.data.appointmentId,
            rating:        parsed.data.rating,
            comment:       parsed.data.comment,
          })`,
    )
    return out
  })

  patchFile('src/app/api/appointments/[id]/route.ts', (src) => {
    if (src.includes('!!(appointment.doctorId || appointment.facilityId)')) return src
    return src.replace(
      `        appointment.status === 'COMPLETED' &&
        !!appointment.doctorId &&
        !appointment.review,`,
      `        appointment.status === 'COMPLETED' &&
        !!(appointment.doctorId || appointment.facilityId) &&
        !appointment.review,`,
    )
  })

  patchFile('src/components/reviews/ReviewForm.tsx', (src) => {
    if (src.includes('facilityId?: string')) return src
    let out = src.replace(
      `interface ReviewFormProps {
  doctorId: string
  appointmentId?: string
  instantConsultId?: string
  onSuccess?: () => void
}

export default function ReviewForm({
  doctorId,
  appointmentId,
  instantConsultId,
  onSuccess,
}: ReviewFormProps) {`,
      `interface ReviewFormProps {
  doctorId?: string
  facilityId?: string
  appointmentId?: string
  instantConsultId?: string
  onSuccess?: () => void
}

export default function ReviewForm({
  doctorId,
  facilityId,
  appointmentId,
  instantConsultId,
  onSuccess,
}: ReviewFormProps) {`,
    )
    out = out.replace(
      `      const payload = instantConsultId
        ? { doctorId, instantConsultId, rating, comment }
        : { doctorId, appointmentId, rating, comment }`,
      `      const payload = instantConsultId
        ? { doctorId, instantConsultId, rating, comment }
        : { ...(doctorId ? { doctorId } : {}), ...(facilityId ? { facilityId } : {}), appointmentId, rating, comment }`,
    )
    return out
  })

  patchFile('src/app/appointments/[id]/rating/page.tsx', (src) => {
    if (src.includes('facilityId: string | null')) return src
    let out = src.replace(
      `  doctorId: string | null
  doctor: string | null`,
      `  doctorId: string | null
  facilityId: string | null
  doctor: string | null
  facility: string | null`,
    )
    out = out.replace(
      `      if (!apt.canReview) {
        setError('يمكن التقييم فقط للمواعيد المكتملة مع طبيب')
      }`,
      `      if (!apt.canReview) {
        setError('يمكن التقييم فقط للمواعيد المكتملة')
      }`,
    )
    out = out.replace(
      `          {appointment?.doctor && (
            <p className="text-slate-300 text-sm mt-2">{appointment.doctor}</p>
          )}`,
      `          {(appointment?.doctor || appointment?.facility) && (
            <p className="text-slate-300 text-sm mt-2">{appointment.doctor ?? appointment.facility}</p>
          )}`,
    )
    out = out.replace(
      `          ) : appointment?.canReview && appointment.doctorId ? (
            <ReviewForm
              doctorId={appointment.doctorId}
              appointmentId={appointmentId}
              onSuccess={() => router.push('/dashboard/client/appointments')}
            />`,
      `          ) : appointment?.canReview && (appointment.doctorId || appointment.facilityId) ? (
            <ReviewForm
              doctorId={appointment.doctorId ?? undefined}
              facilityId={appointment.facilityId ?? undefined}
              appointmentId={appointmentId}
              onSuccess={() => router.push('/dashboard/client/appointments')}
            />`,
    )
    return out
  })

  patchFile('src/lib/notifications/routes.ts', (src) => {
    let out = src
    out = out.replace(
      `  if (type === 'REVIEW_RECEIVED') {
    return '/dashboard/doctor/schedule'
  }`,
      `  if (type === 'REVIEW_RECEIVED') {
    return role === 'FACILITY' ? '/dashboard/facility/reviews' : '/dashboard/doctor/schedule'
  }`,
    )
    out = out.replace(
      `  if (type === 'DOCTOR_REJECTED' || type === 'AI_REJECTED' || type === 'REJECTED') {
    if (role === 'FACILITY') return '/dashboard/facility/pending'
    return '/doctor/pending'
  }`,
      `  if (type === 'DOCTOR_REJECTED' || type === 'AI_REJECTED' || type === 'REJECTED') {
    if (role === 'FACILITY') return '/facility/pending'
    return '/doctor/pending'
  }`,
    )
    out = out.replace(
      `  if (type === 'FACILITY_REJECTED') {
    return '/dashboard/facility/pending'
  }`,
      `  if (type === 'FACILITY_APPROVED') {
    return '/dashboard/facility/overview'
  }

  if (type === 'FACILITY_REJECTED') {
    return '/facility/pending'
  }`,
    )
    return out
  })

  // ---------------------------------------------------------------------------
  // 6. Navbar & Facility Appointments / On-Call / Settings UI Upgrades
  // ---------------------------------------------------------------------------
  patchFile('src/components/common/Navbar.tsx', (src) => {
    let out = src
    out = out.replace(
      `    case Role.FACILITY: return '/dashboard/facility/doctors'`,
      `    case Role.FACILITY: return '/dashboard/facility/overview'`,
    )
    if (!out.includes('/dashboard/facility/availability')) {
      out = out.replace(
        `      { href: '/dashboard/facility/overview', label: t('nav.facility_overview') },
      { href: '/dashboard/facility/departments', label: t('nav.departments') },
      { href: '/dashboard/facility/department-doctors', label: t('nav.dept_doctors') },
      { href: '/dashboard/facility/on-call',      label: t('nav.on_call') },
      { href: '/dashboard/facility/appointments', label: t('nav.my_appointments') },`,
        `      { href: '/dashboard/facility/overview', label: t('nav.facility_overview') },
      { href: '/dashboard/facility/availability', label: t('nav.availability') },
      { href: '/dashboard/facility/departments', label: t('nav.departments') },
      { href: '/dashboard/facility/department-doctors', label: t('nav.dept_doctors') },
      { href: '/dashboard/facility/on-call',      label: t('nav.on_call') },
      { href: '/dashboard/facility/appointments', label: t('nav.my_appointments') },
      { href: '/dashboard/facility/reviews', label: t('nav.reviews') },`,
      )
    }
    if (!out.includes("role === Role.FACILITY ? '/dashboard/facility/settings'")) {
      out = out.replace(
        `                    {role === Role.DOCTOR && (
                      <Link href="/dashboard/doctor/settings" onClick={() => setUserMenuOpen(false)}
                        className="flex items-center gap-2 px-3 py-2.5 text-sm text-slate-300 hover:bg-primary/10 hover:text-white transition-all">
                        ⚙️ {t('nav.settings')}
                      </Link>
                    )}`,
        `                    {(role === Role.DOCTOR || role === Role.FACILITY) && (
                      <Link
                        href={role === Role.FACILITY ? '/dashboard/facility/settings' : '/dashboard/doctor/settings'}
                        onClick={() => setUserMenuOpen(false)}
                        className="flex items-center gap-2 px-3 py-2.5 text-sm text-slate-300 hover:bg-primary/10 hover:text-white transition-all"
                      >
                        ⚙️ {t('nav.settings')}
                      </Link>
                    )}`,
      )
    }
    return out
  })

  writeFile(
    'src/app/dashboard/facility/appointments/page.tsx',
    `'use client'

import { useState, useEffect } from 'react'
import { useSession } from 'next-auth/react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { useAppointments, type Appointment } from '@/hooks/useAppointments'
import DashboardShell from '@/components/dashboard/DashboardShell'
import { useAppLocale } from '@/hooks/useAppLocale'

interface FacilityDoctor {
  doctorId: string
  doctor: { firstName: string; lastName: string }
}

const STATUS_COLORS: Record<string, string> = {
  PENDING: 'bg-amber-500/10 text-amber-400 border-amber-500/20',
  CONFIRMED: 'bg-blue-500/10 text-blue-400 border-blue-500/20',
  COMPLETED: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20',
  CANCELLED: 'bg-red-500/10 text-red-400 border-red-500/20',
  NO_SHOW: 'bg-slate-500/10 text-slate-400 border-slate-500/20',
}

const FILTERS = ['all', 'PENDING', 'CONFIRMED', 'COMPLETED', 'CANCELLED', 'NO_SHOW'] as const

export default function FacilityAppointmentsPage() {
  const { data: session, status } = useSession()
  const router = useRouter()
  const tf = useTranslations('dashboard.facility')
  const ta = useTranslations('appointment')
  const td = useTranslations('dashboard')
  const { dateLocale } = useAppLocale()

  const [activeFilter, setActiveFilter] = useState<string>('all')
  const [doctorFilter, setDoctorFilter] = useState('')
  const [fromDate, setFromDate] = useState('')
  const [toDate, setToDate] = useState('')
  const [doctors, setDoctors] = useState<FacilityDoctor[]>([])
  const [modalAction, setModalAction] = useState<{
    type: 'complete' | 'cancel'
    appointmentId: string
  } | null>(null)
  const [modalText, setModalText] = useState('')
  const [submittingModal, setSubmittingModal] = useState(false)

  const {
    appointments,
    total,
    isLoading,
    confirmAppointment,
    completeAppointment,
    cancelAppointment,
    noShowAppointment,
    refetch,
  } = useAppointments({
    limit: 50,
    ...(activeFilter !== 'all' ? { status: activeFilter } : {}),
    ...(doctorFilter ? { doctorId: doctorFilter } : {}),
    ...(fromDate ? { fromDate } : {}),
    ...(toDate ? { toDate } : {}),
  })

  useEffect(() => {
    if (status === 'unauthenticated') {
      router.push('/login')
      return
    }
    if (session && session.user.role !== 'FACILITY') {
      router.push('/unauthorized')
      return
    }
    fetch('/api/facility/doctors')
      .then((r) => r.json())
      .then((d) => setDoctors(d.data ?? []))
      .catch(() => {})
  }, [session, status, router])

  const pending = appointments.filter((a) => a.status === 'PENDING')
  const upcoming = appointments.filter((a) => a.status === 'CONFIRMED')

  const filterLabel = (key: string) =>
    key === 'all' ? tf('appointments_filter_all') : ta(\`status.\${key}\` as 'status.PENDING')

  async function submitModal() {
    if (!modalAction) return
    setSubmittingModal(true)
    try {
      if (modalAction.type === 'complete') {
        await completeAppointment(modalAction.appointmentId, modalText.trim() || undefined)
      } else {
        await cancelAppointment(
          modalAction.appointmentId,
          modalText.trim() || tf('appointments_cancel_default'),
        )
      }
      setModalAction(null)
      setModalText('')
    } finally {
      setSubmittingModal(false)
    }
  }

  return (
    <DashboardShell>
      <div className="max-w-4xl mx-auto px-4 sm:px-6 py-10">
        <div className="flex flex-wrap items-start justify-between gap-4 mb-8">
          <div>
            <Link href="/dashboard/facility/overview" className="text-slate-400 hover:text-white text-sm">
              ← {tf('overview_title')}
            </Link>
            <h1 className="text-2xl font-bold text-white mt-2">{tf('appointments_title')}</h1>
            <p className="text-slate-400 text-sm mt-1">{tf('appointments_subtitle', { count: total })}</p>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-3 mb-6">
          <div className="bg-amber-500/10 border border-amber-500/20 rounded-xl p-4">
            <p className="text-2xl font-bold text-amber-400">{pending.length}</p>
            <p className="text-slate-400 text-xs mt-1">{ta('status.PENDING')}</p>
          </div>
          <div className="bg-blue-500/10 border border-blue-500/20 rounded-xl p-4">
            <p className="text-2xl font-bold text-blue-400">{upcoming.length}</p>
            <p className="text-slate-400 text-xs mt-1">{ta('status.CONFIRMED')}</p>
          </div>
          <div className="bg-emerald-500/10 border border-emerald-500/20 rounded-xl p-4">
            <p className="text-2xl font-bold text-emerald-400">
              {appointments.filter((a) => a.status === 'COMPLETED').length}
            </p>
            <p className="text-slate-400 text-xs mt-1">{ta('status.COMPLETED')}</p>
          </div>
        </div>

        <div className="flex flex-wrap gap-3 mb-4">
          <select
            value={doctorFilter}
            onChange={(e) => setDoctorFilter(e.target.value)}
            className="bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-white text-sm"
          >
            <option value="" className="bg-slate-900">
              {tf('appointments_all_doctors')}
            </option>
            {doctors.map((d) => (
              <option key={d.doctorId} value={d.doctorId} className="bg-slate-900">
                د. {d.doctor.firstName} {d.doctor.lastName}
              </option>
            ))}
          </select>

          <input
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            aria-label={tf('appointments_from_date')}
            className="bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-white text-sm"
            dir="ltr"
          />
          <input
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            aria-label={tf('appointments_to_date')}
            className="bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-white text-sm"
            dir="ltr"
          />

          {(doctorFilter || fromDate || toDate || activeFilter !== 'all') && (
            <button
              type="button"
              onClick={() => {
                setDoctorFilter('')
                setFromDate('')
                setToDate('')
                setActiveFilter('all')
              }}
              className="px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 text-xs"
            >
              {tf('appointments_reset_filters')}
            </button>
          )}
        </div>

        <div className="flex flex-wrap gap-2 mb-6">
          {FILTERS.map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => setActiveFilter(key)}
              className={\`px-3 py-1.5 rounded-xl text-xs font-medium border transition-all \${
                activeFilter === key
                  ? 'border-teal-500/40 bg-teal-500/15 text-teal-300'
                  : 'border-white/10 bg-white/[0.03] text-slate-400 hover:text-white'
              }\`}
            >
              {filterLabel(key)}
            </button>
          ))}
        </div>

        {modalAction && (
          <div className="mb-6 rounded-2xl p-5 bg-white/[0.04] border border-teal-500/30 space-y-3">
            <p className="text-white font-semibold text-sm">
              {modalAction.type === 'complete'
                ? tf('appointments_notes_prompt')
                : tf('appointments_cancel_reason')}
            </p>
            <textarea
              value={modalText}
              onChange={(e) => setModalText(e.target.value)}
              rows={2}
              className="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-white text-sm resize-none"
            />
            <div className="flex gap-2">
              <button
                type="button"
                disabled={submittingModal}
                onClick={() => void submitModal()}
                className="px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-medium disabled:opacity-50"
              >
                {submittingModal ? '...' : tf('save_btn')}
              </button>
              <button
                type="button"
                onClick={() => {
                  setModalAction(null)
                  setModalText('')
                }}
                className="px-4 py-2 rounded-xl bg-white/5 text-slate-300 text-xs"
              >
                {tf('close_panel')}
              </button>
            </div>
          </div>
        )}

        {isLoading ? (
          <div className="flex justify-center py-16">
            <div className="animate-spin w-8 h-8 border-2 border-teal-500 border-t-transparent rounded-full" />
          </div>
        ) : appointments.length === 0 ? (
          <div className="text-center py-16 bg-white/[0.03] border border-white/[0.08] rounded-2xl">
            <div className="text-4xl mb-3">📅</div>
            <p className="text-slate-400">{tf('appointments_empty')}</p>
          </div>
        ) : (
          <div className="space-y-3">
            {appointments.map((apt) => (
              <FacilityAppointmentCard
                key={apt.id}
                apt={apt}
                dateLocale={dateLocale}
                tf={tf}
                ta={ta}
                td={td}
                onConfirm={apt.status === 'PENDING' ? () => void confirmAppointment(apt.id) : undefined}
                onComplete={
                  apt.status === 'CONFIRMED'
                    ? () => {
                        setModalText('')
                        setModalAction({ type: 'complete', appointmentId: apt.id })
                      }
                    : undefined
                }
                onNoShow={apt.status === 'CONFIRMED' ? () => void noShowAppointment(apt.id) : undefined}
                onCancel={
                  ['PENDING', 'CONFIRMED'].includes(apt.status)
                    ? () => {
                        setModalText('')
                        setModalAction({ type: 'cancel', appointmentId: apt.id })
                      }
                    : undefined
                }
              />
            ))}
          </div>
        )}

        {!isLoading && appointments.length > 0 && (
          <button
            type="button"
            onClick={() => void refetch()}
            className="mt-6 text-slate-400 hover:text-white text-sm"
          >
            {tf('appointments_refresh')}
          </button>
        )}
      </div>
    </DashboardShell>
  )
}

function FacilityAppointmentCard({
  apt,
  dateLocale,
  tf,
  ta,
  td,
  onConfirm,
  onComplete,
  onNoShow,
  onCancel,
}: {
  apt: Appointment
  dateLocale: string
  tf: (key: string, values?: Record<string, string | number>) => string
  ta: (key: string) => string
  td: (key: string, values?: Record<string, string | number>) => string
  onConfirm?: () => void
  onComplete?: () => void
  onNoShow?: () => void
  onCancel?: () => void
}) {
  const date = new Date(apt.scheduledAt)
  return (
    <div className="bg-white/[0.03] border border-white/[0.08] rounded-2xl p-5">
      <div className="flex items-start justify-between gap-4">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 mb-2 flex-wrap">
            <span className={\`px-2.5 py-1 text-xs font-medium rounded-full border \${STATUS_COLORS[apt.status]}\`}>
              {ta(\`status.\${apt.status}\` as 'status.PENDING')}
            </span>
            <span className="text-xs text-slate-500">
              {apt.type === 'ONLINE' ? \`💻 \${ta('online')}\` : \`🏥 \${ta('in_person')}\`}
            </span>
          </div>

          {apt.doctor && <p className="text-white font-semibold text-sm">{apt.doctor}</p>}
          {apt.doctorDetails?.specialization && (
            <p className="text-emerald-400 text-xs mb-1">{apt.doctorDetails.specialization}</p>
          )}
          {!apt.doctor && apt.facility && (
            <p className="text-white font-semibold text-sm">{apt.facility}</p>
          )}

          {apt.clientName && (
            <p className="text-slate-400 text-xs mt-1">
              {tf('appointments_client')}: {apt.clientName}
            </p>
          )}

          <p className="text-slate-300 text-sm mt-2">
            {date.toLocaleDateString(dateLocale, {
              weekday: 'long',
              year: 'numeric',
              month: 'long',
              day: 'numeric',
            })}
          </p>
          <p className="text-slate-400 text-xs mt-0.5">
            {date.toLocaleTimeString(dateLocale, { hour: '2-digit', minute: '2-digit' })} · {apt.duration}{' '}
            {td('minutes')}
          </p>

          {apt.reason && (
            <p className="text-slate-500 text-xs mt-1">
              {td('reason_label')}: {apt.reason}
            </p>
          )}
          {apt.doctorNotes && (
            <p className="text-teal-300/80 text-xs mt-1">📝 {apt.doctorNotes}</p>
          )}
          {apt.cancelReason && (
            <p className="text-red-400/70 text-xs mt-1">
              {td('cancel_reason_label')}: {apt.cancelReason}
            </p>
          )}
          {apt.fee != null && (
            <p className="text-teal-400 text-xs mt-1">
              {td('fee_label')}: {apt.fee} π · {apt.isPaid ? td('paid') : td('unpaid')}
            </p>
          )}
        </div>

        <div className="flex flex-col gap-2 flex-shrink-0">
          {onConfirm && (
            <button
              type="button"
              onClick={onConfirm}
              className="px-3 py-1.5 bg-blue-500/10 hover:bg-blue-500/20 border border-blue-500/20 text-blue-400 rounded-lg text-xs"
            >
              {tf('appointments_confirm')}
            </button>
          )}
          {onComplete && (
            <button
              type="button"
              onClick={onComplete}
              className="px-3 py-1.5 bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/20 text-emerald-400 rounded-lg text-xs"
            >
              {tf('appointments_complete')}
            </button>
          )}
          {onNoShow && (
            <button
              type="button"
              onClick={onNoShow}
              className="px-3 py-1.5 bg-slate-500/10 hover:bg-slate-500/20 border border-slate-500/20 text-slate-400 rounded-lg text-xs"
            >
              {tf('appointments_no_show')}
            </button>
          )}
          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="px-3 py-1.5 bg-red-500/10 hover:bg-red-500/20 border border-red-500/20 text-red-400 rounded-lg text-xs"
            >
              {ta('cancel')}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
`,
  )

  // ---------------------------------------------------------------------------
  // 7. On-Call, Settings, Onboarding, Verification & Public Facilities
  // ---------------------------------------------------------------------------
  patchFile('src/app/dashboard/facility/on-call/page.tsx', (src) => {
    let out = src
    if (!out.includes('useAppLocale')) {
      out = out.replace(
        `import DashboardShell from '@/components/dashboard/DashboardShell'`,
        `import DashboardShell from '@/components/dashboard/DashboardShell'\nimport { useAppLocale } from '@/hooks/useAppLocale'`,
      )
      out = out.replace(
        `  const tf = useTranslations('dashboard.facility')`,
        `  const tf = useTranslations('dashboard.facility')\n  const { locale, dateLocale } = useAppLocale()\n  const isAr = locale === 'ar'`,
      )
      out = out.replace(
        `    return \`\${s.toLocaleDateString('ar-SA', { dateStyle: 'short' })} \${s.toLocaleTimeString('ar-SA', { timeStyle: 'short' })} — \${e.toLocaleTimeString('ar-SA', { timeStyle: 'short' })}\``,
        `    return \`\${s.toLocaleDateString(dateLocale, { dateStyle: 'short' })} \${s.toLocaleTimeString(dateLocale, { timeStyle: 'short' })} — \${e.toLocaleTimeString(dateLocale, { timeStyle: 'short' })}\``,
      )
      out = out.replace(
        `                        {ON_CALL_SHIFT_LABELS[t]?.ar ?? t}`,
        `                        {(isAr ? ON_CALL_SHIFT_LABELS[t]?.ar : ON_CALL_SHIFT_LABELS[t]?.en) ?? t}`,
      )
      out = out.replace(
        `                          {ON_CALL_SHIFT_LABELS[s.shiftType]?.ar ?? s.shiftType}`,
        `                          {(isAr ? ON_CALL_SHIFT_LABELS[s.shiftType]?.ar : ON_CALL_SHIFT_LABELS[s.shiftType]?.en) ?? s.shiftType}`,
      )
    }
    if (!out.includes('\n  isPublished: boolean')) {
      out = out.replace(
        `  isActiveNow: boolean
  notes: string | null`,
        `  isPublished: boolean
  isActiveNow: boolean
  notes: string | null`,
      )
    }
    if (!out.includes('togglePublish')) {
      out = out.replace(
        `  async function removeShift(id: string) {
    await fetch(\`/api/facility/on-call/\${id}\`, { method: 'DELETE' })
    await load()
  }`,
        `  async function togglePublish(id: string, isPublished: boolean) {
    await fetch(\`/api/facility/on-call/\${id}\`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ isPublished: !isPublished }),
    })
    await load()
  }

  async function removeShift(id: string) {
    await fetch(\`/api/facility/on-call/\${id}\`, { method: 'DELETE' })
    await load()
  }`,
      )
      out = out.replace(
        `                      <button
                        type="button"
                        onClick={() => void removeShift(s.id)}
                        className="text-red-400 text-xs hover:underline flex-shrink-0"
                      >
                        {tf('on_call_delete')}
                      </button>`,
        `                      <div className="flex items-center gap-2 flex-shrink-0">
                        <button
                          type="button"
                          onClick={() => void togglePublish(s.id, s.isPublished)}
                          className={\`px-2.5 py-1 rounded-lg text-xs border \${
                            s.isPublished
                              ? 'border-teal-500/30 text-teal-300 bg-teal-500/10'
                              : 'border-white/10 text-slate-400 bg-white/5'
                          }\`}
                        >
                          {s.isPublished ? tf('on_call_published') : tf('on_call_draft')}
                        </button>
                        <button
                          type="button"
                          onClick={() => void removeShift(s.id)}
                          className="text-red-400 text-xs hover:underline"
                        >
                          {tf('on_call_delete')}
                        </button>
                      </div>`,
      )
    }
    return out
  })

  patchFile('src/app/dashboard/facility/settings/page.tsx', (src) => {
    let out = src
    if (!out.includes('licenseExpiryDate')) {
      out = out.replace(
        `  approvalStatus: string
  averageRating: number`,
        `  licenseNumber?: string
  licenseExpiryDate?: string | null
  approvalStatus: string
  averageRating: number`,
      )
      out = out.replace(
        `  const tf = useTranslations('dashboard.facility')`,
        `  const tf = useTranslations('dashboard.facility')\n  const tFac = useTranslations('facilities')`,
      )
      out = out.replace(
        `    country: 'SA',
    city: '',
  })`,
        `    country: 'SA',
    city: '',
    licenseExpiryDate: '',
  })`,
      )
      out = out.replace(
        `        country: p.country ?? 'SA',
        city: p.city ?? '',
      })`,
        `        country: p.country ?? 'SA',
        city: p.city ?? '',
        licenseExpiryDate: p.licenseExpiryDate ? p.licenseExpiryDate.slice(0, 10) : '',
      })`,
      )
      out = out.replace(
        `<p className="text-slate-500 text-xs">{TYPE_LABELS[profile.type] ?? profile.type}</p>`,
        `<p className="text-slate-500 text-xs">{tFac(\`types.\${profile.type}\` as 'types.CLINIC')} · {profile.licenseNumber ? \`\${tf('settings_license')}: \${profile.licenseNumber}\` : ''}</p>`,
      )
      out = out.replace(
        `              <div>
                <label className="block text-slate-400 text-xs mb-1">{tf('settings_address')}</label>
                <input
                  value={form.address}
                  onChange={(e) => setForm((f) => ({ ...f, address: e.target.value }))}
                  className="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2.5 text-white text-sm"
                  required
                />
              </div>`,
        `              <div className="grid sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-slate-400 text-xs mb-1">{tf('settings_address')}</label>
                  <input
                    value={form.address}
                    onChange={(e) => setForm((f) => ({ ...f, address: e.target.value }))}
                    className="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2.5 text-white text-sm"
                    required
                  />
                </div>
                <div>
                  <label className="block text-slate-400 text-xs mb-1">{tf('settings_license_expiry')}</label>
                  <input
                    type="date"
                    value={form.licenseExpiryDate}
                    onChange={(e) => setForm((f) => ({ ...f, licenseExpiryDate: e.target.value }))}
                    className="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2.5 text-white text-sm"
                    dir="ltr"
                  />
                </div>
              </div>`,
      )
    }
    return out
  })

  writeFile(
    'src/app/facility/pending/page.tsx',
    `'use client'

import { useSession } from 'next-auth/react'
import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import Navbar from '@/components/common/Navbar'
import Link from 'next/link'
import { useAppLocale } from '@/hooks/useAppLocale'

export default function FacilityPendingPage() {
  const { data: session, status } = useSession()
  const router = useRouter()
  const { locale, dir } = useAppLocale()
  const isAr = locale === 'ar'
  const [approvalNotes, setApprovalNotes] = useState<string | null>(null)

  useEffect(() => {
    if (status === 'unauthenticated') {
      router.push('/login')
      return
    }
    if (session?.user?.role && session.user.role !== 'FACILITY') {
      router.push('/')
      return
    }
    if (session?.user?.approvalStatus === 'APPROVED') {
      router.push('/dashboard/facility/overview')
      return
    }
    if (session?.user?.role === 'FACILITY') {
      fetch('/api/facility/profile', { cache: 'no-store' })
        .then((r) => r.json())
        .then((d) => {
          if (d.data?.approvalStatus === 'APPROVED') {
            router.push('/dashboard/facility/overview')
            return
          }
          if (d.data?.approvalNotes) setApprovalNotes(d.data.approvalNotes)
        })
        .catch(() => {})
    }
  }, [session, status, router])

  const isRejected = session?.user?.approvalStatus === 'REJECTED'

  return (
    <div className="min-h-screen bg-slate-950" dir={dir}>
      <Navbar locale={locale} />
      <div className="max-w-lg mx-auto px-4 sm:px-6 py-20 text-center">
        <div className="bg-white/[0.03] border border-white/[0.08] rounded-2xl p-10">
          {isRejected ? (
            <>
              <div className="text-5xl mb-4">❌</div>
              <h1 className="text-2xl font-bold text-white mb-3">
                {isAr ? 'تم رفض طلبك' : 'Application Rejected'}
              </h1>
              <p className="text-slate-400 mb-4 leading-relaxed">
                {isAr
                  ? 'للأسف، تم رفض طلب تسجيل منشأتك. يرجى مراجعة الملاحظات والمستندات المطلوبة ثم إعادة التقديم.'
                  : 'Your facility application was rejected. Please review the notes and required documents, then resubmit.'}
              </p>
              {approvalNotes && (
                <div className="mb-6 p-4 rounded-xl bg-red-500/10 border border-red-500/25 text-red-300 text-sm text-start">
                  <p className="font-semibold mb-1">{isAr ? 'سبب الرفض:' : 'Rejection reason:'}</p>
                  <p>{approvalNotes}</p>
                </div>
              )}
              <div className="flex flex-wrap justify-center gap-3">
                <Link
                  href="/onboarding/facility"
                  className="px-6 py-3 bg-emerald-500 hover:bg-emerald-400 text-white rounded-xl text-sm font-medium transition-all"
                >
                  {isAr ? 'تعديل البيانات وإعادة التقديم' : 'Update & Resubmit'}
                </Link>
                <Link
                  href="/facility/verify"
                  className="px-6 py-3 bg-white/10 hover:bg-white/15 border border-white/10 text-white rounded-xl text-sm font-medium transition-all"
                >
                  {isAr ? 'رفع المستندات' : 'Upload Documents'}
                </Link>
              </div>
            </>
          ) : (
            <>
              <div className="text-5xl mb-4">⏳</div>
              <h1 className="text-2xl font-bold text-white mb-3">
                {isAr ? 'منشأتك قيد المراجعة' : 'Facility Under Review'}
              </h1>
              <p className="text-slate-400 mb-6 leading-relaxed">
                {isAr
                  ? 'شكراً لتسجيل منشأتك! يقوم فريقنا حالياً بمراجعة المستندات والترخيص. سيتم إعلامك فور اتخاذ القرار.'
                  : 'Thank you for registering your facility! Our team is reviewing your license and documents.'}
              </p>
              <div className="flex flex-col gap-3">
                <div className="flex items-center gap-3 bg-amber-500/10 border border-amber-500/20 rounded-xl px-4 py-3 text-start">
                  <span className="text-2xl">📋</span>
                  <div>
                    <p className="text-amber-400 font-medium text-sm">
                      {isAr ? 'ماذا يحدث الآن؟' : 'What happens now?'}
                    </p>
                    <p className="text-slate-400 text-xs mt-0.5">
                      {isAr ? 'يراجع فريقنا ترخيص منشأتك ومستنداتها' : 'Our verification team reviews your facility license'}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-3 bg-blue-500/10 border border-blue-500/20 rounded-xl px-4 py-3 text-start">
                  <span className="text-2xl">⏱</span>
                  <div>
                    <p className="text-blue-400 font-medium text-sm">
                      {isAr ? 'المدة المتوقعة' : 'Expected time'}
                    </p>
                    <p className="text-slate-400 text-xs mt-0.5">
                      {isAr ? 'عادةً خلال 1-3 أيام عمل' : 'Usually 1–3 business days'}
                    </p>
                  </div>
                </div>
              </div>
              <Link
                href="/facility/verify"
                className="inline-block mt-4 px-6 py-2.5 rounded-xl text-sm text-violet-400 border border-violet-500/30 bg-violet-500/10 hover:bg-violet-500/20 transition-all"
              >
                📄 {isAr ? 'رفع / تحديث المستندات' : 'Upload / Update Documents'}
              </Link>
              <Link href="/" className="inline-block mt-4 ms-3 text-sm text-slate-400 hover:text-white transition-colors">
                {isAr ? 'العودة للصفحة الرئيسية' : 'Back to Home'}
              </Link>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
`,
  )

  patchFile('src/app/facility/verify/page.tsx', (src) => {
    let out = src
    if (!out.includes('/dashboard/facility/overview')) {
      out = out.replace(
        `router.push('/dashboard/facility/doctors')`,
        `router.push('/dashboard/facility/overview')`,
      )
    }
    if (!out.includes('useAppLocale')) {
      out = out.replace(
        `import Navbar from '@/components/common/Navbar'`,
        `import Navbar from '@/components/common/Navbar'\nimport { useAppLocale } from '@/hooks/useAppLocale'`,
      )
      out = out.replace(
        `  const router = useRouter()`,
        `  const router = useRouter()\n  const { locale, dir } = useAppLocale()`,
      )
      out = out.replace(
        `<div className="min-h-screen bg-background" dir="rtl">\n      <Navbar locale="ar" />`,
        `<div className="min-h-screen bg-background" dir={dir}>\n      <Navbar locale={locale} />`,
      )
    }
    return out
  })

  patchFile('src/app/onboarding/facility/page.tsx', (src) => {
    let out = src
    if (!out.includes('licenseExpiryDate')) {
      out = out.replace(
        `    licenseNumber: '',
    description: '',`,
        `    licenseNumber: '',
    licenseExpiryDate: '',
    description: '',`,
      )
      out = out.replace(
        `          <div>
            <label className="block text-sm text-slate-300 mb-2">رقم الترخيص <span className="text-red-400">*</span></label>
            <input name="licenseNumber" value={form.licenseNumber} onChange={handleChange}
              placeholder="رقم ترخيص المنشأة" dir="ltr"
              className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white text-sm focus:outline-none focus:border-violet-500/50" />
          </div>`,
        `          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-sm text-slate-300 mb-2">رقم الترخيص <span className="text-red-400">*</span></label>
              <input name="licenseNumber" value={form.licenseNumber} onChange={handleChange}
                placeholder="رقم ترخيص المنشأة" dir="ltr"
                className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white text-sm focus:outline-none focus:border-violet-500/50" />
            </div>
            <div>
              <label className="block text-sm text-slate-300 mb-2">تاريخ انتهاء الترخيص</label>
              <input type="date" name="licenseExpiryDate" value={form.licenseExpiryDate} onChange={handleChange}
                dir="ltr"
                className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white text-sm focus:outline-none focus:border-violet-500/50" />
            </div>
          </div>`,
      )
    }
    return out
  })

  patchFile('src/app/facilities/page.tsx', (src) => {
    if (src.includes('buildPageHref')) return src
    return src.replace(
      `  return (`,
      `  const buildPageHref = (p: number) => {
    const qs = new URLSearchParams()
    qs.set('page', String(p))
    if (params.city) qs.set('city', params.city)
    if (params.type) qs.set('type', params.type)
    return \`?\${qs.toString()}\`
  }
  return (`,
    )
      .replace(`href={\`?page=\${page-1}\`}`, `href={buildPageHref(page - 1)}`)
      .replace(`href={\`?page=\${page+1}\`}`, `href={buildPageHref(page + 1)}`)
  })

  patchFile('src/app/facilities/[id]/page.tsx', (src) => {
    let out = src
    if (!out.includes('getLocaleMeta')) {
      out = out.replace(
        `import { getLocale } from 'next-intl/server'`,
        `import { getLocale, getTranslations } from 'next-intl/server'\nimport { getLocaleMeta } from '@/i18n/locales'`,
      )
      out = out.replace(
        `  const locale  = await getLocale() as 'ar' | 'en'`,
        `  const rawLocale = await getLocale()\n  const meta = getLocaleMeta(rawLocale)\n  const locale = meta.code\n  const tFac = await getTranslations('facilities')\n  const tDays = await getTranslations('dashboard.days')`,
      )
      out = out.replace(
        `<div className="min-h-screen" style={{background:'#080c14'}} dir="rtl">`,
        `<div className="min-h-screen" style={{background:'#080c14'}} dir={meta.dir}>`,
      )
      out = out.replace(
        `<p className="text-white text-sm font-medium mb-1">{DAY_LABELS[a.dayOfWeek]}</p>`,
        `<p className="text-white text-sm font-medium mb-1">{tDays(a.dayOfWeek)}</p>`,
      )
      out = out.replace(
        `{ON_CALL_SHIFT_LABELS[s.shiftType]?.ar ?? s.shiftType}`,
        `{(locale === 'ar' ? ON_CALL_SHIFT_LABELS[s.shiftType]?.ar : ON_CALL_SHIFT_LABELS[s.shiftType]?.en) ?? s.shiftType}`,
      )
      out = out.replace(
        `{new Date(r.createdAt).toLocaleDateString('ar-SA')}`,
        `{new Date(r.createdAt).toLocaleDateString(meta.dateLocale)}`,
      )
      out = out.replace(
        `{typeInfo.icon} {typeInfo.label}`,
        `{typeInfo.icon} {tFac(\`types.\${facility.type}\` as 'types.CLINIC')}`,
      )
    }
    return out
  })

  patchFile('src/app/admin/facilities/[id]/verify/page.tsx', (src) => {
    if (src.includes('licenseExpiryDate')) return src
    let out = src.replace(
      `  licenseNumber: string`,
      `  licenseNumber: string\n  licenseExpiryDate?: string | null`,
    )
    out = out.replace(
      `                { label: 'رقم الترخيص', value: facility.licenseNumber },`,
      `                { label: 'رقم الترخيص', value: facility.licenseNumber },\n                { label: 'انتهاء الترخيص', value: facility.licenseExpiryDate ? new Date(facility.licenseExpiryDate).toLocaleDateString('ar-SA') : '—' },`,
    )
    return out
  })

  // ---------------------------------------------------------------------------
  // 8. Translation Keys across all 8 Locales
  // ---------------------------------------------------------------------------
  const FACILITY_I18N = {
    ar: {
      stat_departments: 'الأقسام النشطة',
      stat_on_call_now: 'المناوبون الآن',
      stat_rating: 'التقييم العام',
      availability_title: 'أوقات عمل المنشأة',
      availability_subtitle: 'حدد أيام وساعات العمل لاستقبال الحجوزات المباشرة',
      availability_saved: 'تم حفظ أوقات عمل المنشأة بنجاح ✅',
      save_availability: 'حفظ أوقات العمل',
      overview_setup_availability_hint: 'لم تحدد أوقات عمل المنشأة بعد — أضف ساعات العمل ليتمكن المرضى من الحجز مباشرة',
      close_panel: 'إغلاق',
      save_btn: 'حفظ',
      edit_btn: 'تعديل',
      confirm_remove: 'تأكيد الحذف',
      edit_role: 'تعديل الدور',
      searching: 'جاري البحث...',
      doctors_search_title: 'البحث عن طبيب معتمد وربطه بالمنشأة',
      doctors_search_placeholder: 'ابحث باسم الطبيب أو التخصص...',
      doctors_search_empty: 'لم يتم العثور على أطباء مطابقين',
      doctors_link_btn: '+ ربط بالمنشأة',
      doctors_already_linked: 'مرتبط مسبقاً',
      doctors_linked_ok: 'تم ربط الطبيب بالمنشأة بنجاح ✅',
      doctors_unlinked_ok: 'تم فصل الطبيب عن المنشأة',
      doctors_link_error: 'تعذر ربط الطبيب',
      doctors_unlink_btn: 'فصل',
      departments_add_btn: '+ قسم جديد',
      departments_new_title: 'إضافة قسم جديد',
      departments_name_label: 'اسم القسم (عربي)',
      departments_name_en_label: 'اسم القسم (إنجليزي)',
      departments_icon_label: 'الأيقونة',
      departments_added_ok: 'تمت إضافة القسم بنجاح ✅',
      departments_save_error: 'تعذر حفظ القسم',
      on_call_published: 'منشور',
      on_call_draft: 'مسودة',
      appointments_from_date: 'من تاريخ',
      appointments_to_date: 'إلى تاريخ',
      appointments_reset_filters: 'مسح الفلاتر',
      settings_license: 'رقم الترخيص',
      settings_license_expiry: 'تاريخ انتهاء الترخيص',
      reviews_title: 'تقييمات المنشأة',
      reviews_subtitle: 'آراء المرضى وتقييماتهم لخدمات المنشأة',
      reviews_count_label: 'إجمالي التقييمات',
      reviews_empty: 'لا توجد تقييمات للمنشأة بعد',
    },
    en: {
      stat_departments: 'Active Departments',
      stat_on_call_now: 'On Call Now',
      stat_rating: 'Overall Rating',
      availability_title: 'Facility Working Hours',
      availability_subtitle: 'Set weekly hours to allow direct patient bookings',
      availability_saved: 'Facility working hours saved successfully ✅',
      save_availability: 'Save Working Hours',
      overview_setup_availability_hint: 'Working hours not configured yet — add hours so patients can book directly',
      close_panel: 'Close',
      save_btn: 'Save',
      edit_btn: 'Edit',
      confirm_remove: 'Confirm',
      edit_role: 'Edit Role',
      searching: 'Searching...',
      doctors_search_title: 'Search approved doctors to link',
      doctors_search_placeholder: 'Search by doctor name or specialty...',
      doctors_search_empty: 'No matching doctors found',
      doctors_link_btn: '+ Link Doctor',
      doctors_already_linked: 'Already linked',
      doctors_linked_ok: 'Doctor linked successfully ✅',
      doctors_unlinked_ok: 'Doctor unlinked from facility',
      doctors_link_error: 'Could not link doctor',
      doctors_unlink_btn: 'Unlink',
      departments_add_btn: '+ New Department',
      departments_new_title: 'Add Custom Department',
      departments_name_label: 'Department Name',
      departments_name_en_label: 'English Name',
      departments_icon_label: 'Icon',
      departments_added_ok: 'Department added successfully ✅',
      departments_save_error: 'Could not save department',
      on_call_published: 'Published',
      on_call_draft: 'Draft',
      appointments_from_date: 'From date',
      appointments_to_date: 'To date',
      appointments_reset_filters: 'Reset filters',
      settings_license: 'License No.',
      settings_license_expiry: 'License Expiry Date',
      reviews_title: 'Facility Reviews',
      reviews_subtitle: 'Patient ratings and feedback for your facility',
      reviews_count_label: 'Total Reviews',
      reviews_empty: 'No facility reviews yet',
    },
    de: {
      stat_departments: 'Aktive Abteilungen',
      stat_on_call_now: 'Jetzt im Dienst',
      stat_rating: 'Gesamtbewertung',
      availability_title: 'Öffnungszeiten der Einrichtung',
      availability_subtitle: 'Wöchentliche Arbeitszeiten für direkte Buchungen festlegen',
      availability_saved: 'Öffnungszeiten erfolgreich gespeichert ✅',
      save_availability: 'Arbeitszeiten speichern',
      overview_setup_availability_hint: 'Öffnungszeiten noch nicht konfiguriert — Zeiten hinzufügen für Buchungen',
      close_panel: 'Schließen',
      save_btn: 'Speichern',
      edit_btn: 'Bearbeiten',
      confirm_remove: 'Bestätigen',
      edit_role: 'Rolle bearbeiten',
      searching: 'Suche läuft...',
      doctors_search_title: 'Geprüfte Ärzte suchen und verknüpfen',
      doctors_search_placeholder: 'Nach Name oder Fachgebiet suchen...',
      doctors_search_empty: 'Keine passenden Ärzte gefunden',
      doctors_link_btn: '+ Verknüpfen',
      doctors_already_linked: 'Bereits verknüpft',
      doctors_linked_ok: 'Arzt erfolgreich verknüpft ✅',
      doctors_unlinked_ok: 'Verknüpfung entfernt',
      doctors_link_error: 'Arzt konnte nicht verknüpft werden',
      doctors_unlink_btn: 'Trennen',
      departments_add_btn: '+ Neue Abteilung',
      departments_new_title: 'Abteilung hinzufügen',
      departments_name_label: 'Abteilungsname',
      departments_name_en_label: 'Englischer Name',
      departments_icon_label: 'Symbol',
      departments_added_ok: 'Abteilung hinzugefügt ✅',
      departments_save_error: 'Abteilung konnte nicht gespeichert werden',
      on_call_published: 'Veröffentlicht',
      on_call_draft: 'Entwurf',
      appointments_from_date: 'Von',
      appointments_to_date: 'Bis',
      appointments_reset_filters: 'Filter zurücksetzen',
      settings_license: 'Lizenznummer',
      settings_license_expiry: 'Lizenzablaufdatum',
      reviews_title: 'Bewertungen',
      reviews_subtitle: 'Patientenbewertungen Ihrer Einrichtung',
      reviews_count_label: 'Bewertungen gesamt',
      reviews_empty: 'Noch keine Bewertungen',
    },
    es: {
      stat_departments: 'Departamentos Activos',
      stat_on_call_now: 'De guardia ahora',
      stat_rating: 'Calificación general',
      availability_title: 'Horario del centro',
      availability_subtitle: 'Configura el horario semanal para reservas directas',
      availability_saved: 'Horario guardado correctamente ✅',
      save_availability: 'Guardar horario',
      overview_setup_availability_hint: 'Horario sin configurar — añade horas para permitir reservas',
      close_panel: 'Cerrar',
      save_btn: 'Guardar',
      edit_btn: 'Editar',
      confirm_remove: 'Confirmar',
      edit_role: 'Editar rol',
      searching: 'Buscando...',
      doctors_search_title: 'Buscar médicos aprobados',
      doctors_search_placeholder: 'Buscar por nombre o especialidad...',
      doctors_search_empty: 'No se encontraron médicos',
      doctors_link_btn: '+ Vincular',
      doctors_already_linked: 'Ya vinculado',
      doctors_linked_ok: 'Médico vinculado correctamente ✅',
      doctors_unlinked_ok: 'Médico desvinculado',
      doctors_link_error: 'No se pudo vincular al médico',
      doctors_unlink_btn: 'Desvincular',
      departments_add_btn: '+ Nuevo departamento',
      departments_new_title: 'Añadir departamento',
      departments_name_label: 'Nombre',
      departments_name_en_label: 'Nombre en inglés',
      departments_icon_label: 'Icono',
      departments_added_ok: 'Departamento añadido ✅',
      departments_save_error: 'No se pudo guardar el departamento',
      on_call_published: 'Publicado',
      on_call_draft: 'Borrador',
      appointments_from_date: 'Desde',
      appointments_to_date: 'Hasta',
      appointments_reset_filters: 'Restablecer',
      settings_license: 'N.º de licencia',
      settings_license_expiry: 'Vencimiento de licencia',
      reviews_title: 'Reseñas del centro',
      reviews_subtitle: 'Valoraciones y comentarios de pacientes',
      reviews_count_label: 'Total de reseñas',
      reviews_empty: 'Aún no hay reseñas',
    },
    fr: {
      stat_departments: 'Services actifs',
      stat_on_call_now: 'De garde maintenant',
      stat_rating: 'Note globale',
      availability_title: "Horaires d'ouverture",
      availability_subtitle: 'Définir les horaires hebdomadaires pour les réservations',
      availability_saved: 'Horaires enregistrés ✅',
      save_availability: 'Enregistrer les horaires',
      overview_setup_availability_hint: 'Horaires non configurés — ajoutez des créneaux pour les réservations',
      close_panel: 'Fermer',
      save_btn: 'Enregistrer',
      edit_btn: 'Modifier',
      confirm_remove: 'Confirmer',
      edit_role: 'Modifier le rôle',
      searching: 'Recherche...',
      doctors_search_title: 'Rechercher des médecins approuvés',
      doctors_search_placeholder: 'Rechercher par nom ou spécialité...',
      doctors_search_empty: 'Aucun médecin trouvé',
      doctors_link_btn: '+ Associer',
      doctors_already_linked: 'Déjà associé',
      doctors_linked_ok: 'Médecin associé ✅',
      doctors_unlinked_ok: 'Médecin dissocié',
      doctors_link_error: "Impossible d'associer le médecin",
      doctors_unlink_btn: 'Dissocier',
      departments_add_btn: '+ Nouveau service',
      departments_new_title: 'Ajouter un service',
      departments_name_label: 'Nom du service',
      departments_name_en_label: 'Nom en anglais',
      departments_icon_label: 'Icône',
      departments_added_ok: 'Service ajouté ✅',
      departments_save_error: "Impossible d'enregistrer le service",
      on_call_published: 'Publié',
      on_call_draft: 'Brouillon',
      appointments_from_date: 'Du',
      appointments_to_date: 'Au',
      appointments_reset_filters: 'Réinitialiser',
      settings_license: 'N° de licence',
      settings_license_expiry: 'Expiration de licence',
      reviews_title: "Avis de l'établissement",
      reviews_subtitle: 'Notes et avis des patients',
      reviews_count_label: 'Total des avis',
      reviews_empty: "Aucun avis pour l'instant",
    },
    ru: {
      stat_departments: 'Активные отделения',
      stat_on_call_now: 'На дежурстве',
      stat_rating: 'Общий рейтинг',
      availability_title: 'Часы работы учреждения',
      availability_subtitle: 'Настройте расписание для прямой записи пациентов',
      availability_saved: 'Часы работы сохранены ✅',
      save_availability: 'Сохранить расписание',
      overview_setup_availability_hint: 'Часы работы не настроены — добавьте их для приёма записей',
      close_panel: 'Закрыть',
      save_btn: 'Сохранить',
      edit_btn: 'Изменить',
      confirm_remove: 'Подтвердить',
      edit_role: 'Изменить роль',
      searching: 'Поиск...',
      doctors_search_title: 'Поиск одобренных врачей',
      doctors_search_placeholder: 'Имя врача или специализация...',
      doctors_search_empty: 'Врачи не найдены',
      doctors_link_btn: '+ Привязать',
      doctors_already_linked: 'Уже привязан',
      doctors_linked_ok: 'Врач успешно привязан ✅',
      doctors_unlinked_ok: 'Врач отвязан',
      doctors_link_error: 'Не удалось привязать врача',
      doctors_unlink_btn: 'Отвязать',
      departments_add_btn: '+ Новое отделение',
      departments_new_title: 'Добавить отделение',
      departments_name_label: 'Название',
      departments_name_en_label: 'Название (англ.)',
      departments_icon_label: 'Иконка',
      departments_added_ok: 'Отделение добавлено ✅',
      departments_save_error: 'Не удалось сохранить отделение',
      on_call_published: 'Опубликовано',
      on_call_draft: 'Черновик',
      appointments_from_date: 'С даты',
      appointments_to_date: 'По дату',
      appointments_reset_filters: 'Сбросить',
      settings_license: 'Номер лицензии',
      settings_license_expiry: 'Срок действия лицензии',
      reviews_title: 'Отзывы об учреждении',
      reviews_subtitle: 'Оценки и отзывы пациентов',
      reviews_count_label: 'Всего отзывов',
      reviews_empty: 'Отзывов пока нет',
    },
    tr: {
      stat_departments: 'Aktif Bölümler',
      stat_on_call_now: 'Şimdi Nöbette',
      stat_rating: 'Genel Puan',
      availability_title: 'Kurum Çalışma Saatleri',
      availability_subtitle: 'Doğrudan randevu için haftalık çalışma saatlerini belirleyin',
      availability_saved: 'Çalışma saatleri kaydedildi ✅',
      save_availability: 'Çalışma Saatlerini Kaydet',
      overview_setup_availability_hint: 'Çalışma saatleri henüz ayarlanmadı — randevular için ekleyin',
      close_panel: 'Kapat',
      save_btn: 'Kaydet',
      edit_btn: 'Düzenle',
      confirm_remove: 'Onayla',
      edit_role: 'Rolü Düzenle',
      searching: 'Aranıyor...',
      doctors_search_title: 'Onaylı doktor ara ve bağla',
      doctors_search_placeholder: 'Doktor adı veya uzmanlık...',
      doctors_search_empty: 'Eşleşen doktor bulunamadı',
      doctors_link_btn: '+ Bağla',
      doctors_already_linked: 'Zaten bağlı',
      doctors_linked_ok: 'Doktor başarıyla bağlandı ✅',
      doctors_unlinked_ok: 'Doktor bağlantısı kaldırıldı',
      doctors_link_error: 'Doktor bağlanamadı',
      doctors_unlink_btn: 'Kaldır',
      departments_add_btn: '+ Yeni Bölüm',
      departments_new_title: 'Bölüm Ekle',
      departments_name_label: 'Bölüm Adı',
      departments_name_en_label: 'İngilizce Adı',
      departments_icon_label: 'Simge',
      departments_added_ok: 'Bölüm eklendi ✅',
      departments_save_error: 'Bölüm kaydedilemedi',
      on_call_published: 'Yayında',
      on_call_draft: 'Taslak',
      appointments_from_date: 'Başlangıç',
      appointments_to_date: 'Bitiş',
      appointments_reset_filters: 'Filtreleri Sıfırla',
      settings_license: 'Lisans No',
      settings_license_expiry: 'Lisans Bitiş Tarihi',
      reviews_title: 'Kurum Değerlendirmeleri',
      reviews_subtitle: 'Hasta puanları ve yorumları',
      reviews_count_label: 'Toplam Değerlendirme',
      reviews_empty: 'Henüz değerlendirme yok',
    },
    zh: {
      stat_departments: '活跃科室',
      stat_on_call_now: '当前值班',
      stat_rating: '综合评分',
      availability_title: '机构营业时间',
      availability_subtitle: '设置每周营业时间以接收患者直接预约',
      availability_saved: '营业时间保存成功 ✅',
      save_availability: '保存营业时间',
      overview_setup_availability_hint: '尚未设置营业时间 — 请先设置以便患者直接预约',
      close_panel: '关闭',
      save_btn: '保存',
      edit_btn: '编辑',
      confirm_remove: '确认',
      edit_role: '编辑职务',
      searching: '搜索中...',
      doctors_search_title: '搜索并关联认证医生',
      doctors_search_placeholder: '按医生姓名或专科搜索...',
      doctors_search_empty: '未找到匹配的医生',
      doctors_link_btn: '+ 关联医生',
      doctors_already_linked: '已关联',
      doctors_linked_ok: '医生关联成功 ✅',
      doctors_unlinked_ok: '已取消关联',
      doctors_link_error: '无法关联医生',
      doctors_unlink_btn: '取消关联',
      departments_add_btn: '+ 新建科室',
      departments_new_title: '添加自定义科室',
      departments_name_label: '科室名称',
      departments_name_en_label: '英文名称',
      departments_icon_label: '图标',
      departments_added_ok: '科室添加成功 ✅',
      departments_save_error: '无法保存科室',
      on_call_published: '已发布',
      on_call_draft: '草稿',
      appointments_from_date: '开始日期',
      appointments_to_date: '结束日期',
      appointments_reset_filters: '重置筛选',
      settings_license: '许可证号',
      settings_license_expiry: '许可证到期日',
      reviews_title: '机构评价',
      reviews_subtitle: '患者对您机构的评分与反馈',
      reviews_count_label: '总评价数',
      reviews_empty: '暂无机构评价',
    },
  }

  const NAV_REVIEWS_I18N = {
    ar: '⭐ التقييمات',
    en: '⭐ Reviews',
    de: '⭐ Bewertungen',
    es: '⭐ Reseñas',
    fr: '⭐ Avis',
    ru: '⭐ Отзывы',
    tr: '⭐ Değerlendirmeler',
    zh: '⭐ 评价',
  }

  for (const locale of Object.keys(FACILITY_I18N)) {
    patchJsonFile(`src/messages/${locale}.json`, (obj) => {
      let changed = false
      obj.dashboard = obj.dashboard || {}
      obj.dashboard.facility = obj.dashboard.facility || {}
      for (const [k, v] of Object.entries(FACILITY_I18N[locale])) {
        if (obj.dashboard.facility[k] !== v) {
          obj.dashboard.facility[k] = v
          changed = true
        }
      }
      obj.dashboard.nav = obj.dashboard.nav || {}
      if (!obj.dashboard.nav.reviews) {
        obj.dashboard.nav.reviews = NAV_REVIEWS_I18N[locale]
        changed = true
      }
      return changed
    })
  }

  // ---------------------------------------------------------------------------
  // 9. Unit Tests
  // ---------------------------------------------------------------------------
  writeFile(
    'src/lib/facility/availability-validation.test.ts',
    `import { describe, expect, it } from 'vitest'
import { DayOfWeek } from '@prisma/client'
import { validateFacilityAvailabilitySlots } from '@/lib/facility/availability-validation'

describe('validateFacilityAvailabilitySlots', () => {
  it('accepts valid non-overlapping weekly schedule', () => {
    const err = validateFacilityAvailabilitySlots([
      {
        day: DayOfWeek.SUNDAY,
        startTime: '08:00',
        endTime: '18:00',
        slotMinutes: 30,
        isActive: true,
      },
      {
        day: DayOfWeek.MONDAY,
        startTime: '09:00',
        endTime: '17:00',
        slotMinutes: 20,
        isActive: true,
      },
    ])
    expect(err).toBeNull()
  })

  it('rejects duplicate days or endTime <= startTime', () => {
    expect(
      validateFacilityAvailabilitySlots([
        {
          day: DayOfWeek.SUNDAY,
          startTime: '18:00',
          endTime: '08:00',
          slotMinutes: 30,
          isActive: true,
        },
      ]),
    ).not.toBeNull()

    expect(
      validateFacilityAvailabilitySlots([
        {
          day: DayOfWeek.MONDAY,
          startTime: '08:00',
          endTime: '12:00',
          slotMinutes: 30,
          isActive: true,
        },
        {
          day: DayOfWeek.MONDAY,
          startTime: '13:00',
          endTime: '17:00',
          slotMinutes: 30,
          isActive: true,
        },
      ]),
    ).not.toBeNull()
  })
})
`,
  )

  patchFile('src/lib/notifications/routes.test.ts', (src) => {
    if (src.includes('FACILITY_APPROVED')) return src
    return src.replace(
      `  it('routes verification submitted for doctor to profile', () => {
    expect(
      notificationActionPath('VERIFICATION_SUBMITTED', {}, 'DOCTOR'),
    ).toBe('/profile')
  })
})`,
      `  it('routes verification submitted for doctor to profile', () => {
    expect(
      notificationActionPath('VERIFICATION_SUBMITTED', {}, 'DOCTOR'),
    ).toBe('/profile')
  })

  it('routes facility approval, rejection, and reviews accurately', () => {
    expect(notificationActionPath('FACILITY_APPROVED', {}, 'FACILITY')).toBe('/dashboard/facility/overview')
    expect(notificationActionPath('FACILITY_REJECTED', {}, 'FACILITY')).toBe('/facility/pending')
    expect(notificationActionPath('REVIEW_RECEIVED', {}, 'FACILITY')).toBe('/dashboard/facility/reviews')
  })
})`,
    )
  })

  console.log('\nDone!', JSON.stringify(stats))
  if (stats.warnings.length > 0) {
    console.warn('Warnings:', stats.warnings)
  }
}

run()
