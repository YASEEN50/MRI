import { NextRequest } from 'next/server'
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
        displayName = `${doc.firstName} ${doc.lastName}`.trim()
      } else if (u.role === Role.FACILITY && fac) {
        displayName = fac.name
      } else if (cli) {
        displayName = `${cli.firstName} ${cli.lastName}`.trim()
      } else if (doc) {
        displayName = `${doc.firstName} ${doc.lastName}`.trim()
      } else if (fac) {
        displayName = fac.name
      } else if (u.piUsername) {
        displayName = `@${u.piUsername}`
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
