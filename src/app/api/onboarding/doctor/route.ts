// src/app/api/onboarding/doctor/route.ts
import { NextRequest } from 'next/server'
import { requireAuth } from '@/infrastructure/auth/providers/role-guard'
import { prisma } from '@/lib/prisma'
import { ok, fromAppError, serverError, fail } from '@/lib/api-response'
import {
  createPendingAiVerificationSession,
  logVerificationPhase,
  VerificationPipelinePhase,
} from '@/lib/verification/lifecycle'
import { ApprovalStatus, Role } from '@prisma/client'
import { z } from 'zod'

const CredentialSchema = z.object({
  title:       z.string().min(2),
  institution: z.string().min(2),
  country:     z.string().default('SA'),
  year:        z.coerce.number().min(1970).max(new Date().getFullYear()),
  level:       z.string().default('BACHELOR'),
})

const Schema = z.object({
  firstName:         z.string().min(2),
  lastName:          z.string().optional(),
  phone:             z.string().min(9),
  gender:            z.enum(['MALE', 'FEMALE']),
  specialization:    z.string().min(2),
  subSpecialization: z.string().optional(),
  licenseNumber:     z.string().min(3),
  yearsOfExperience: z.number().min(0).max(60).optional(),
  consultationFee:   z.number().positive().optional(),
  city:              z.string().optional(),
  country:           z.string().length(2).optional().default('SA'),
  bio:               z.string().optional(),
  credentials:       z.array(CredentialSchema).optional(),
})

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAuth({ roles: [Role.DOCTOR] })
    if (!auth.success) return fromAppError(auth.error)

    const body   = await req.json()
    const parsed = Schema.safeParse(body)
    if (!parsed.success) {
      console.error('[onboarding/doctor] validation error:', parsed.error.flatten())
      return fail('بيانات غير صحيحة: ' + parsed.error.issues[0]?.message, { code: 'BAD_REQUEST', status: 400 })
    }

    const data   = parsed.data
    const userId = auth.context.userId

    const existingProfile = await prisma.doctorProfile.findUnique({
      where: { userId },
      select: { id: true, approvalStatus: true },
    })
    if (existingProfile?.approvalStatus === ApprovalStatus.APPROVED) {
      return fail('حسابك معتمد — لا يمكن إعادة تقديم طلب التحقق', { code: 'BAD_REQUEST', status: 400 })
    }

    // تحقق أن licenseNumber غير مستخدم
    const existingLicense = await prisma.doctorProfile.findFirst({
      where: { licenseNumber: data.licenseNumber, userId: { not: userId } },
      select: { id: true },
    })
    if (existingLicense) return fail('رقم الترخيص مستخدم مسبقاً', { code: 'BAD_REQUEST', status: 400 })

    // إنشاء أو تحديث الملف
    const doctor = await prisma.doctorProfile.upsert({
      where: { userId },
      update: {
        firstName:         data.firstName,
        lastName:          data.lastName ?? '',
        phone:             data.phone,
        gender:            data.gender,
        specialization:    data.specialization,
        subSpecialization: data.subSpecialization,
        licenseNumber:     data.licenseNumber,
        licenseImageUrl:   '',
        yearsOfExperience: data.yearsOfExperience ?? 0,
        consultationFee:   data.consultationFee,
        city:              data.city,
        country:           data.country,
        bio:               data.bio,
        ...(existingProfile ? {} : { approvalStatus: ApprovalStatus.PENDING }),
      },
      create: {
        userId,
        firstName:         data.firstName,
        lastName:          data.lastName ?? '',
        phone:             data.phone,
        gender:            data.gender,
        specialization:    data.specialization,
        subSpecialization: data.subSpecialization,
        licenseNumber:     data.licenseNumber,
        licenseImageUrl:   '',
        yearsOfExperience: data.yearsOfExperience ?? 0,
        consultationFee:   data.consultationFee,
        city:              data.city,
        country:           data.country,
        bio:               data.bio,
        approvalStatus:    ApprovalStatus.PENDING,
        languages:         ['ar'],
      },
    })

    // حفظ الشهادات
    if (data.credentials && data.credentials.length > 0) {
      // حذف القديم وإنشاء الجديد
      await prisma.doctorCredential.deleteMany({ where: { doctorId: doctor.id } })
      await prisma.doctorCredential.createMany({
        data: data.credentials.map(c => ({
          doctorId:    doctor.id,
          title:       c.title,
          institution: c.institution,
          country:     c.country,
          year:        c.year,
          documentUrl: '',
        })),
      })
    }

    // ── جلسة تحقق v2: PENDING_AI فور التسجيل (مسار /api/doctor/verification-status)
    const { sessionId, created } = await createPendingAiVerificationSession(doctor.id, userId)
    if (created) {
      logVerificationPhase(VerificationPipelinePhase.PENDING_AI, {
        doctorId:  doctor.id,
        sessionId,
        userId,
        source:    'onboarding/doctor',
      })
    }

    // سجل قديم للتوافق مع لوحات تعتمد على doctor_verifications
    const hasDv = await prisma.doctorVerification.findUnique({ where: { doctorId: doctor.id } }).catch(() => null)
    if (!hasDv) {
      await prisma.doctorVerification.create({
        data: {
          doctorId: doctor.id,
          verificationStatus: 'PENDING',
          currentStage:       'UPLOAD_CERTIFICATE',
        },
      })
    }

    return ok({ message: 'تم إرسال طلبك بنجاح، في انتظار المراجعة' })
  } catch (err) {
    console.error('[POST /api/onboarding/doctor]', err)
    return serverError()
  }
}
