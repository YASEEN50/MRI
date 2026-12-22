import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Role } from '@prisma/client'

vi.mock('@/lib/prisma', () => ({
  prisma: {
    clientProfile: { findUnique: vi.fn() },
    doctorProfile: { findUnique: vi.fn() },
    appointment: { findFirst: vi.fn() },
    instantConsultRequest: { findFirst: vi.fn() },
  },
}))

import { prisma } from '@/lib/prisma'
import { canAccessMedicalRecord } from '@/lib/medical-records/access'

const mockedPrisma = prisma as unknown as {
  clientProfile: { findUnique: ReturnType<typeof vi.fn> }
  doctorProfile: { findUnique: ReturnType<typeof vi.fn> }
  appointment: { findFirst: ReturnType<typeof vi.fn> }
  instantConsultRequest: { findFirst: ReturnType<typeof vi.fn> }
}

describe('canAccessMedicalRecord cross-doctor sharing', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockedPrisma.clientProfile.findUnique
      .mockResolvedValueOnce(null)
      .mockResolvedValue({ userId: 'patient-user' })
    mockedPrisma.doctorProfile.findUnique.mockResolvedValue({ id: 'doc-b' })
    mockedPrisma.appointment.findFirst.mockResolvedValue({ id: 'appt-1' })
    mockedPrisma.instantConsultRequest.findFirst.mockResolvedValue(null)
  })

  it('allows another doctor to read an explicitly shared, unexpired record when a relationship exists', async () => {
    const allowed = await canAccessMedicalRecord(
      { userId: 'doc-b-user', role: Role.DOCTOR },
      {
        id: 'rec-1',
        clientId: 'client-prof-1',
        doctorId: 'doc-a',
        isShared: true,
        sharedUntil: new Date(Date.now() + 60_000),
      },
    )
    expect(allowed).toBe(true)
  })

  it('blocks unshared records authored by another doctor', async () => {
    const allowed = await canAccessMedicalRecord(
      { userId: 'doc-b-user', role: Role.DOCTOR },
      {
        id: 'rec-2',
        clientId: 'client-prof-1',
        doctorId: 'doc-a',
        isShared: false,
        sharedUntil: null,
      },
    )
    expect(allowed).toBe(false)
  })

  it('blocks expired shared records authored by another doctor', async () => {
    const allowed = await canAccessMedicalRecord(
      { userId: 'doc-b-user', role: Role.DOCTOR },
      {
        id: 'rec-3',
        clientId: 'client-prof-1',
        doctorId: 'doc-a',
        isShared: true,
        sharedUntil: new Date(Date.now() - 60_000),
      },
    )
    expect(allowed).toBe(false)
  })

  it('blocks another doctor with no confirmed appointment or consultation relationship', async () => {
    mockedPrisma.appointment.findFirst.mockResolvedValue(null)
    mockedPrisma.instantConsultRequest.findFirst.mockResolvedValue(null)
    const allowed = await canAccessMedicalRecord(
      { userId: 'doc-b-user', role: Role.DOCTOR },
      {
        id: 'rec-4',
        clientId: 'client-prof-1',
        doctorId: 'doc-a',
        isShared: true,
        sharedUntil: null,
      },
    )
    expect(allowed).toBe(false)
  })
})
