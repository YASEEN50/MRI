// src/app/api/appointments/route.ts
import { NextRequest } from 'next/server'
import { AppointmentPurpose, Role, TransactionStatus, TransactionType } from '@prisma/client'
import { cleanOptionalText, resolveInitialTravelStatus } from '@/lib/appointments/surgery'
import { requireAuth, requirePatientAuth } from '@/infrastructure/auth/providers/role-guard'
import { ok, created, fromAppError, serverError, fail } from '@/lib/api-response'
import { prisma } from '@/lib/prisma'
import { z } from 'zod'
import { canActAsPatient, hasCompleteClientProfile, CLIENT_PROFILE_REQUIRED_CODE } from '@/lib/client/patient-access'
import { createRemindersForAppointment } from '@/lib/cron/reminders.service'
import { doctorHasActivePremioByProfileId } from '@/lib/premio/active-premio'
import { appointmentVideoFields } from '@/lib/appointments/online-video'
import { assertBookableSlot, createBookedAppointment } from '@/lib/appointments/booking'
import { BookingSlotError, SLOT_TAKEN_CODE } from '@/lib/appointments/booking-rules'
import { parsePagination } from '@/lib/api-pagination'
import { notifyAppointmentBooked } from '@/lib/appointments/notifications'
import { isOnlineBookingEnabled } from '@/lib/appointments/online-video'
import { buildFacilityAppointmentWhere } from '@/lib/facility/appointment-scope'

const CreateSchema = z.object({
  doctorId:           z.string().uuid().optional(),
  facilityId:         z.string().uuid().optional(),
  type:               z.enum(['IN_PERSON', 'ONLINE']),
  purpose:            z.nativeEnum(AppointmentPurpose).optional(),
  scheduledAt:        z.string().datetime(),
  duration:           z.number().min(15).max(240),
  reason:             z.string().max(500).optional(),
  notes:              z.string().max(1000).optional(),
  procedureName:      z.string().max(200).optional(),
  hospitalDepartment: z.string().max(160).optional(),
  preOpRequirements:  z.string().max(2000).optional(),
  estimatedStayDays:  z.number().int().min(1).max(180).optional(),
  travelArrivalDate:  z.string().datetime().optional(),
  travelNotes:        z.string().max(1500).optional(),
})

// GET — جلب المواعيد حسب الدور
export async function GET(req: NextRequest) {
  try {
    const auth = await requireAuth()
    if (!auth.success) return fromAppError(auth.error)

    const { userId, role } = auth.context
    const { page, limit, skip } = parsePagination(req.nextUrl.searchParams)
    const status = req.nextUrl.searchParams.get('status')
    const purposeParam = req.nextUrl.searchParams.get('purpose')
    const purposeFilter =
      purposeParam && Object.values(AppointmentPurpose).includes(purposeParam as AppointmentPurpose)
        ? (purposeParam as AppointmentPurpose)
        : null
    const doctorId = req.nextUrl.searchParams.get('doctorId')
    const fromDate = req.nextUrl.searchParams.get('fromDate')
    const toDate = req.nextUrl.searchParams.get('toDate')

    let where: any = { deletedAt: null }
    const scopeAll = req.nextUrl.searchParams.get('scope') === 'all'
    const asPatient = req.nextUrl.searchParams.get('as') === 'patient'
    let skipSharedDateFilter = false

    if (asPatient && canActAsPatient(role)) {
      where.clientId = userId
    } else if (role === Role.DOCTOR) {
      const doctor = await prisma.doctorProfile.findUnique({ where: { userId }, select: { id: true } })
      if (!doctor) return ok([], { total: 0, page, limit })
      where.doctorId = doctor.id
    } else if (role === Role.FACILITY) {
      const facility = await prisma.facilityProfile.findUnique({ where: { userId }, select: { id: true } })
      if (!facility) return ok([], { total: 0, page, limit })
      where = await buildFacilityAppointmentWhere(facility.id, {
        doctorId,
        status,
        purpose: purposeFilter,
        fromDate,
        toDate,
      })
      skipSharedDateFilter = true
    } else if (canActAsPatient(role) && (role === Role.CLIENT || !scopeAll)) {
      where.clientId = userId
    }

    if (!skipSharedDateFilter) {
      if (status) where.status = status
      if (purposeFilter) where.purpose = purposeFilter
      if (fromDate || toDate) {
        where.scheduledAt = {}
        if (fromDate) where.scheduledAt.gte = new Date(fromDate)
        if (toDate) {
          const end = new Date(toDate)
          end.setHours(23, 59, 59, 999)
          where.scheduledAt.lte = end
        }
      }
    }

    const [appointments, total] = await prisma.$transaction([
      prisma.appointment.findMany({
        where, skip, take: limit,
        orderBy: { scheduledAt: 'desc' },
        include: {
          doctor:   { select: { id: true, firstName: true, lastName: true, specialization: true, avatarUrl: true, city: true, country: true, paymentPolicy: true, depositPercentage: true } },
          facility: { select: { id: true, name: true, type: true, city: true, country: true } },
          client:   {
            select: {
              id: true,
              email: true,
              piUsername: true,
              clientProfile: { select: { firstName: true, lastName: true, country: true } },
            },
          },
          review:   { select: { id: true, rating: true } },
          medicalRecords: {
            where: { deletedAt: null },
            orderBy: { createdAt: 'desc' },
            select: { id: true, type: true },
          },
        },
      }),
      prisma.appointment.count({ where }),
    ])

    const cancelledIds = appointments
      .filter((a: any) => a.status === 'CANCELLED')
      .map((a: any) => a.id as string)
    const refundByAppointment = new Map<string, { status: 'COMPLETED' | 'PENDING'; amount: number; failureReason: string | null }>()
    if (cancelledIds.length > 0) {
      const refundRows = await prisma.transaction.findMany({
        where: {
          appointmentId: { in: cancelledIds },
          type: TransactionType.REFUND,
          status: { in: [TransactionStatus.COMPLETED, TransactionStatus.PENDING] },
        },
        orderBy: { createdAt: 'desc' },
        select: { appointmentId: true, status: true, amountTotal: true, notes: true },
      })
      for (const r of refundRows) {
        if (!r.appointmentId || refundByAppointment.has(r.appointmentId)) continue
        let failureReason: string | null = null
        try {
          const parsedNotes = JSON.parse(r.notes ?? '{}') as Record<string, unknown>
          if (typeof parsedNotes.failureReason === 'string' && parsedNotes.failureReason.trim()) {
            failureReason = parsedNotes.failureReason
          }
        } catch {
          failureReason = null
        }
        refundByAppointment.set(r.appointmentId, {
          status: r.status === TransactionStatus.COMPLETED ? 'COMPLETED' : 'PENDING',
          amount: Number(r.amountTotal),
          failureReason,
        })
      }
    }
    const canSeeRefundReason =
      auth.context.role === Role.DOCTOR ||
      auth.context.role === Role.FACILITY ||
      auth.context.role === Role.ADMIN ||
      auth.context.role === Role.OWNER

    return ok(
      appointments.map((a: any) => ({
        id:           a.id,
        status:       a.status,
        type:               a.type,
        purpose:            a.purpose ?? 'CONSULTATION',
        procedureName:      a.procedureName ?? null,
        providerCountry:    a.facility?.country ?? a.doctor?.country ?? null,
        clientCountry:      a.client?.clientProfile?.country ?? null,
        surgeryCountry:     a.surgeryCountry ?? a.facility?.country ?? a.doctor?.country ?? null,
        surgeryCity:        a.surgeryCity ?? a.facility?.city ?? a.doctor?.city ?? null,
        hospitalDepartment: a.hospitalDepartment ?? null,
        preOpRequirements:  a.preOpRequirements ?? null,
        estimatedStayDays:  a.estimatedStayDays ?? null,
        travelStatus:       a.travelStatus ?? 'NOT_REQUIRED',
        travelArrivalDate:  a.travelArrivalDate ?? null,
        travelConfirmedAt:  a.travelConfirmedAt ?? null,
        travelNotes:        a.travelNotes ?? null,
        scheduledAt:        a.scheduledAt,
        duration:     a.duration,
        reason:       a.reason,
        notes:        a.notes,
        doctorNotes:  a.doctorNotes,
        cancelReason: a.cancelReason,
        fee:          a.fee ? Number(a.fee) : null,
        depositAmount: a.depositAmount ? Number(a.depositAmount) : null,
        isPaid:       a.isPaid,
        isDepositPaid: a.isDepositPaid,
        paymentPolicy: a.doctor?.paymentPolicy ?? 'PAY_ON_SERVICE',
        depositPercentage: a.doctor ? Number(a.doctor.depositPercentage) : 0,
        createdAt:    a.createdAt,
        doctorId:     a.doctorId,
        facilityId:   a.facilityId,
        clientId:     a.clientId,
        doctor:       a.doctor ? `د. ${a.doctor.firstName} ${a.doctor.lastName}` : null,
        doctorDetails: a.doctor ? {
          id:             a.doctor.id,
          specialization: a.doctor.specialization,
          avatarUrl:      a.doctor.avatarUrl,
        } : null,
        facility:     a.facility?.name ?? null,
        clientName:   a.client?.clientProfile
          ? `${a.client.clientProfile.firstName} ${a.client.clientProfile.lastName}`
          : (a.client?.piUsername ? `@${a.client.piUsername}` : (a.client?.email ?? null)),
        hasReview:    !!a.review,
        medicalRecordId: (() => {
          const list = (a.medicalRecords ?? []) as Array<{ id: string; type: string }>
          const primary = list.find((r) => r.type === 'PRESCRIPTION' || r.type === 'DIAGNOSIS') ?? list[0]
          return primary?.id ?? null
        })(),
        medicalRecordType: (() => {
          const list = (a.medicalRecords ?? []) as Array<{ id: string; type: string }>
          const primary = list.find((r) => r.type === 'PRESCRIPTION' || r.type === 'DIAGNOSIS') ?? list[0]
          return primary?.type ?? null
        })(),
        medicalRecordsCount: Array.isArray(a.medicalRecords) ? a.medicalRecords.length : 0,
        reviewRating: a.review?.rating ?? null,
        refundStatus: refundByAppointment.get(a.id)?.status ?? null,
        refundAmount: refundByAppointment.get(a.id)?.amount ?? null,
        refundFailureReason: canSeeRefundReason
          ? (refundByAppointment.get(a.id)?.failureReason ?? null)
          : null,
        ...appointmentVideoFields({
          id: a.id,
          type: a.type,
          status: a.status,
          scheduledAt: a.scheduledAt,
          duration: a.duration,
        }),
      })),
      { total, page, limit }
    )
  } catch (err) {
    console.error('[GET /api/appointments]', err)
    return serverError()
  }
}

// POST — إنشاء موعد جديد
export async function POST(req: NextRequest) {
  try {
    const auth = await requirePatientAuth()
    if (!auth.success) return fromAppError(auth.error)

    // One-tap signup: client details are asked here, at booking, only.
    if (
      auth.context.role !== Role.OWNER &&
      auth.context.role !== Role.ADMIN &&
      !(await hasCompleteClientProfile(auth.context.userId))
    ) {
      return fail('أكمل بياناتك أولاً لإتمام الحجز', {
        code: CLIENT_PROFILE_REQUIRED_CODE,
        status: 422,
      })
    }

    const body   = await req.json()
    const parsed = CreateSchema.safeParse(body)
    if (!parsed.success) return fail('بيانات غير صحيحة', { code: 'BAD_REQUEST', status: 400 })

    const {
      doctorId,
      facilityId,
      type,
      purpose: requestedPurpose,
      scheduledAt,
      duration,
      reason,
      notes,
      procedureName,
      hospitalDepartment,
      preOpRequirements,
      estimatedStayDays,
      travelArrivalDate,
      travelNotes,
    } = parsed.data
    const purpose = requestedPurpose ?? AppointmentPurpose.CONSULTATION

    if (purpose === AppointmentPurpose.SURGERY && type !== 'IN_PERSON') {
      return fail('مواعيد العمليات الجراحية يجب أن تكون حضورية', { code: 'BAD_REQUEST', status: 400 })
    }

    if (type === 'ONLINE' && !isOnlineBookingEnabled()) {
      return fail('الاستشارات عن بعد غير متاحة حالياً — يرجى اختيار موعد حضوري', { code: 'BAD_REQUEST', status: 400 })
    }

    if (!doctorId && !facilityId) {
      return fail('يجب تحديد طبيب أو منشأة', { code: 'BAD_REQUEST', status: 400 })
    }

    const scheduledDate = new Date(scheduledAt)

    let resolvedFee: number | undefined
    let resolvedCountry: string | null = null
    let resolvedCity: string | null = null

    let doctorPayment: { paymentPolicy: string; depositPercentage: unknown } | null = null

    const realUser = await prisma.user.findUnique({
      where: { id: auth.context.userId },
      select: { role: true },
    })
    const isRealOwner = realUser?.role === Role.OWNER

    if (doctorId) {
      const doctor = await prisma.doctorProfile.findFirst({
        where: {
          id: doctorId,
          deletedAt: null,
          approvalStatus: 'APPROVED',
          user: { isActive: true },
        },
        select: { id: true, userId: true, city: true, country: true, consultationFee: true, paymentPolicy: true, depositPercentage: true },
      })
      if (!doctor) return fail('الطبيب غير متاح للحجز', { code: 'BAD_REQUEST', status: 400 })
      resolvedCountry = doctor.country ?? null
      resolvedCity = doctor.city ?? null
      const isOwnerSelfPreviewDoctor = doctor.userId === auth.context.userId && isRealOwner
      if (doctor.userId === auth.context.userId && !isOwnerSelfPreviewDoctor) {
        return fail('لا يمكنك حجز موعد مع نفسك — يمكنك الحجز لدى طبيب آخر', { code: 'FORBIDDEN', status: 403 })
      }

      doctorPayment = { paymentPolicy: doctor.paymentPolicy, depositPercentage: doctor.depositPercentage }

      if (!isOwnerSelfPreviewDoctor) {
        const listed = await doctorHasActivePremioByProfileId(doctorId)
        if (!listed) return fail('هذا الطبيب غير متاح للحجز حالياً', { code: 'BAD_REQUEST', status: 400 })
      }

      if (doctor.consultationFee != null) {
        resolvedFee = Number(doctor.consultationFee)
      }
    }

    if (facilityId) {
      const facility = await prisma.facilityProfile.findFirst({
        where: { id: facilityId, deletedAt: null, approvalStatus: 'APPROVED' },
        select: { id: true, userId: true, city: true, country: true },
      })
      if (!facility) return fail('المنشأة غير متاحة للحجز', { code: 'BAD_REQUEST', status: 400 })
      resolvedCountry = facility.country ?? resolvedCountry
      resolvedCity = facility.city ?? resolvedCity
      if (facility.userId === auth.context.userId && !isRealOwner) {
        return fail('لا يمكنك حجز موعد في منشأتك الخاصة', { code: 'FORBIDDEN', status: 403 })
      }
    }

    const slotCheck = await assertBookableSlot({
      scheduledAt: scheduledDate,
      duration,
      doctorId,
      facilityId,
    })
    if (!slotCheck.ok) {
      return fail(slotCheck.message, {
        code: slotCheck.code ?? 'BAD_REQUEST',
        status: slotCheck.code === SLOT_TAKEN_CODE ? 409 : 400,
      })
    }

    let appointment
    try {
      appointment = await createBookedAppointment(
        {
          clientId:    auth.context.userId,
          doctorId,
          facilityId,
          type,
          purpose,
          procedureName:      purpose === AppointmentPurpose.SURGERY ? cleanOptionalText(procedureName, 200) : null,
          surgeryCountry:     purpose === AppointmentPurpose.SURGERY ? resolvedCountry : null,
          surgeryCity:        purpose === AppointmentPurpose.SURGERY ? resolvedCity : null,
          hospitalDepartment: purpose === AppointmentPurpose.SURGERY ? cleanOptionalText(hospitalDepartment, 160) : null,
          preOpRequirements:  purpose === AppointmentPurpose.SURGERY ? cleanOptionalText(preOpRequirements, 2000) : null,
          estimatedStayDays:  purpose === AppointmentPurpose.SURGERY ? (estimatedStayDays ?? null) : null,
          travelStatus:       resolveInitialTravelStatus(purpose),
          travelArrivalDate:  purpose === AppointmentPurpose.SURGERY && travelArrivalDate ? new Date(travelArrivalDate) : null,
          travelNotes:        purpose === AppointmentPurpose.SURGERY ? cleanOptionalText(travelNotes, 1500) : null,
          scheduledAt: scheduledDate,
          duration,
          reason,
          notes,
          fee:         resolvedFee,
        },
        {
          scheduledAt: scheduledDate,
          duration,
          doctorId,
          facilityId,
        },
      )
    } catch (err) {
      if (err instanceof BookingSlotError) {
        return fail(err.message, {
          code: err.code,
          status: err.code === SLOT_TAKEN_CODE ? 409 : 400,
        })
      }
      console.error('[POST /api/appointments] booking failed', err)
      return fail('فشل حجز الموعد، يرجى المحاولة مرة أخرى', { code: 'BAD_REQUEST', status: 400 })
    }

    createRemindersForAppointment(appointment.id).catch(console.error)
    notifyAppointmentBooked(appointment.id).catch(console.error)

    return created({
      id: appointment.id,
      status: appointment.status,
      fee: resolvedFee ?? null,
      ...(doctorPayment && {
        paymentPolicy: doctorPayment.paymentPolicy,
        depositPercentage: Number(doctorPayment.depositPercentage),
      }),
    })
  } catch (err) {
    console.error('[POST /api/appointments]', err)
    return serverError()
  }
}
