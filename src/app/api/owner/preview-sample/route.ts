import { NextRequest } from 'next/server'
import { ApprovalStatus, AppointmentStatus, AppointmentType, RecordType, Role } from '@prisma/client'
import { DEFAULT_HOSPITAL_DEPARTMENTS } from '@/lib/facility/department-catalog'
import { requireAuth } from '@/infrastructure/auth/providers/role-guard'
import { prisma } from '@/lib/prisma'
import { forbidden, fromAppError, ok, serverError } from '@/lib/api-response'

export const runtime = 'nodejs'

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAuth()
    if (!auth.success) return fromAppError(auth.error)

    const dbUser = await prisma.user.findFirst({
      where: { id: auth.context.userId, deletedAt: null },
      select: { id: true, role: true, isActive: true, piUsername: true },
    })
    if (!dbUser || !dbUser.isActive || dbUser.role !== Role.OWNER) {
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
    }

    let doctor = await prisma.doctorProfile.findUnique({
      where: { userId: dbUser.id },
      select: { id: true, approvalStatus: true },
    })

    if (!doctor) {
      doctor = await prisma.doctorProfile.create({
        data: {
          userId: dbUser.id,
          firstName: dbUser.piUsername ? `د. ${dbUser.piUsername}` : 'د. المالك',
          lastName: '(معاينة)',
          specialization: 'طب عام وباطنية',
          licenseNumber: `OWNER-PREVIEW-${dbUser.id.slice(0, 8).toUpperCase()}`,
          licenseImageUrl: '/api/avatars/owner-preview',
          approvalStatus: ApprovalStatus.APPROVED,
          approvedAt: new Date(),
          approvedBy: dbUser.id,
          country: 'SA',
          city: 'Riyadh',
          address: 'عيادة المعاينة التجريبية — مركز المنصة الطبي',
          consultationFee: 5,
          acceptsInstantConsult: false,
        },
        select: { id: true, approvalStatus: true },
      })
    } else if (doctor.approvalStatus !== ApprovalStatus.APPROVED) {
      await prisma.doctorProfile.update({
        where: { id: doctor.id },
        data: { approvalStatus: ApprovalStatus.APPROVED, deletedAt: null },
      })
    }

    const sampleEmail = `preview-patient-${dbUser.id.slice(0, 8)}@mri.local`
    let patientUser = await prisma.user.findUnique({
      where: { email: sampleEmail },
      select: { id: true },
    })
    if (!patientUser) {
      patientUser = await prisma.user.create({
        data: {
          email: sampleEmail,
          role: Role.CLIENT,
          isActive: true,
        },
        select: { id: true },
      })
    }

    let patientProfile = await prisma.clientProfile.findUnique({
      where: { userId: patientUser.id },
      select: { id: true },
    })
    if (!patientProfile) {
      patientProfile = await prisma.clientProfile.create({
        data: {
          userId: patientUser.id,
          firstName: 'مريض',
          lastName: 'تجريبي (معاينة)',
          bloodType: 'O+',
          allergies: ['البنسلين'],
          chronicDiseases: ['ضغط دم معتدل'],
          country: 'SA',
          city: 'Riyadh',
        },
        select: { id: true },
      })
    }

    const recentLab = await prisma.medicalRecord.findFirst({
      where: {
        clientId: patientProfile.id,
        doctorId: doctor.id,
        type: RecordType.LAB_RESULT,
        deletedAt: null,
      },
      select: { id: true },
    })
    if (!recentLab) {
      await prisma.medicalRecord.create({
        data: {
          clientId: patientProfile.id,
          doctorId: doctor.id,
          type: RecordType.LAB_RESULT,
          title: 'تحليل صورة دم شاملة CBC ووظائف كلى (عينة معاينة)',
          description: 'الهيموغلوبين: 13.8 g/dL | السكر الصائم: 96 mg/dL | الكرياتينين: 0.9 mg/dL — جميع القيم مستقرة.',
          isShared: true,
        },
      })
    }

    const windowStart = new Date(Date.now() - 10 * 60 * 1000)
    const existingAppt = await prisma.appointment.findFirst({
      where: {
        doctorId: doctor.id,
        clientId: patientUser.id,
        status: AppointmentStatus.CONFIRMED,
        deletedAt: null,
        createdAt: { gte: windowStart },
      },
      orderBy: { createdAt: 'desc' },
      select: { id: true },
    })

    if (existingAppt) {
      return ok({
        appointmentId: existingAppt.id,
        videoUrl: `/appointments/${existingAppt.id}/video`,
        scheduleUrl: '/dashboard/doctor/schedule',
        alreadyExisted: true,
      })
    }

    const scheduledAt = new Date(Date.now() + 2 * 60 * 1000)
    const createdAppt = await prisma.appointment.create({
      data: {
        clientId: patientUser.id,
        doctorId: doctor.id,
        type: AppointmentType.ONLINE,
        status: AppointmentStatus.CONFIRMED,
        scheduledAt,
        duration: 30,
        reason: 'موعد معاينة تجريبي — استشارة فيديو وإصدار وصفة طبية',
        notes: 'تم إنشاء هذا الموعد من وضع معاينة المالك لاختبار غرفة الفيديو وملف المريض والوصفة.',
        fee: 5,
        isPaid: true,
        paidAt: new Date(),
      },
      select: { id: true },
    })

    return ok({
      appointmentId: createdAppt.id,
      videoUrl: `/appointments/${createdAppt.id}/video`,
      scheduleUrl: '/dashboard/doctor/schedule',
      alreadyExisted: false,
    })
  } catch (err) {
    console.error('[POST /api/owner/preview-sample]', err)
    return serverError()
  }
}
