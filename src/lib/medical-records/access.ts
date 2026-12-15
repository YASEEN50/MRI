// src/lib/medical-records/access.ts
import { Role, AppointmentStatus, InstantConsultStatus } from '@prisma/client'
import { prisma } from '@/lib/prisma'

/** Doctor must have a confirmed/completed appointment OR accepted/completed instant consult with the patient. */
export async function assertDoctorPatientRelationship(
  doctorProfileId: string,
  clientProfileId: string,
): Promise<boolean> {
  const clientProfile = await prisma.clientProfile.findUnique({
    where: { id: clientProfileId },
    select: { userId: true },
  })
  if (!clientProfile) return false

  const [appointmentRel, consultRel] = await Promise.all([
    prisma.appointment.findFirst({
      where: {
        doctorId: doctorProfileId,
        clientId: clientProfile.userId,
        deletedAt: null,
        status: { in: [AppointmentStatus.CONFIRMED, AppointmentStatus.COMPLETED] },
      },
      select: { id: true },
    }),
    prisma.instantConsultRequest.findFirst({
      where: {
        doctorId: doctorProfileId,
        clientId: clientProfileId,
        status: { in: [InstantConsultStatus.ACCEPTED, InstantConsultStatus.COMPLETED] },
      },
      select: { id: true },
    }),
  ])

  return !!(appointmentRel || consultRel)
}

export async function validateAppointmentForMedicalRecord(params: {
  appointmentId: string
  doctorProfileId: string
  clientProfileId: string
}): Promise<boolean> {
  const clientProfile = await prisma.clientProfile.findUnique({
    where: { id: params.clientProfileId },
    select: { userId: true },
  })
  if (!clientProfile) return false

  const appt = await prisma.appointment.findFirst({
    where: {
      id: params.appointmentId,
      doctorId: params.doctorProfileId,
      clientId: clientProfile.userId,
      deletedAt: null,
      status: { in: [AppointmentStatus.CONFIRMED, AppointmentStatus.COMPLETED] },
    },
    select: { id: true },
  })
  return !!appt
}

export interface AuthContext {
  userId: string
  role: Role
}

export async function canAccessMedicalRecord(
  auth: AuthContext,
  record: {
    id: string
    clientId: string
    doctorId: string | null
    isShared: boolean
    sharedUntil: Date | null
  }
): Promise<boolean> {
  const myClientProfile = await prisma.clientProfile.findUnique({
    where: { userId: auth.userId },
    select: { id: true },
  })
  if (myClientProfile?.id === record.clientId) {
    return true
  }
  if (auth.role === Role.ADMIN || auth.role === Role.OWNER || auth.role === Role.CLIENT) {
    return false
  }

  if (auth.role === Role.DOCTOR) {
    const doctor = await prisma.doctorProfile.findUnique({
      where: { userId: auth.userId },
      select: { id: true },
    })
    if (!doctor) return false

    // The issuing doctor can always view the clinical report/prescription they authored
    if (record.doctorId === doctor.id) {
      return true
    }

    if (!record.isShared) return false
    if (record.sharedUntil && record.sharedUntil < new Date()) return false
    if (record.doctorId && record.doctorId !== doctor.id) return false

    return assertDoctorPatientRelationship(doctor.id, record.clientId)
  }

  return false
}

export async function doctorSharedRecordsWhere(userId: string) {
  const doctor = await prisma.doctorProfile.findUnique({
    where: { userId },
    select: { id: true },
  })
  if (!doctor) return null

  const [appointments, consults] = await Promise.all([
    prisma.appointment.findMany({
      where: {
        doctorId: doctor.id,
        deletedAt: null,
        status: { in: [AppointmentStatus.CONFIRMED, AppointmentStatus.COMPLETED] },
      },
      select: { clientId: true },
    }),
    prisma.instantConsultRequest.findMany({
      where: {
        doctorId: doctor.id,
        status: { in: [InstantConsultStatus.ACCEPTED, InstantConsultStatus.COMPLETED] },
      },
      select: { clientId: true },
    }),
  ])

  const userIds = [...new Set(appointments.map((a) => a.clientId))]
  const profiles = userIds.length
    ? await prisma.clientProfile.findMany({
        where: { userId: { in: userIds } },
        select: { id: true },
      })
    : []

  const clientProfileIds = [
    ...new Set([...profiles.map((p) => p.id), ...consults.map((c) => c.clientId)]),
  ]

  const now = new Date()
  if (clientProfileIds.length === 0) {
    return { doctorId: doctor.id }
  }

  return {
    OR: [
      { doctorId: doctor.id },
      {
        clientId: { in: clientProfileIds },
        isShared: true,
        OR: [{ sharedUntil: null }, { sharedUntil: { gt: now } }],
      },
    ],
  }
}
