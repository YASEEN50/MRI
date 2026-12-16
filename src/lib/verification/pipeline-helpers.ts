import { isSaudiLicenseApiConfigured } from '@/lib/verification/saudi-license-api'

export interface VerificationV2FilterInput {
  status?: string | null
  assign?: string | null
  reviewerId?: string | null
  risk?: string | null
  search?: string | null
}

const TERMINAL_STATES = new Set(['APPROVED', 'REJECTED', 'EXPIRED'])

export function isTerminalVerificationState(status?: string | null): boolean {
  return Boolean(status && TERMINAL_STATES.has(status))
}

export function buildVerificationV2Where(input: VerificationV2FilterInput): Record<string, unknown> {
  const statusParam = (input.status ?? 'PENDING_HUMAN').trim() || 'PENDING_HUMAN'
  const currentStateFilter =
    statusParam === 'PENDING_HUMAN'
      ? { in: ['PENDING_HUMAN', 'ADMIN_REVIEW'] }
      : statusParam

  const isHumanQueue = statusParam === 'PENDING_HUMAN'
  const isTerminal = isTerminalVerificationState(statusParam)

  const assignWhere =
    isHumanQueue && input.assign === 'mine' && input.reviewerId
      ? { assignedToId: input.reviewerId }
      : isHumanQueue && input.assign === 'unassigned'
        ? { assignedToId: null }
        : {}

  const riskParam = input.risk?.trim().toUpperCase()
  const riskWhere =
    riskParam && ['HIGH', 'MEDIUM', 'LOW'].includes(riskParam)
      ? { score: { riskLevel: riskParam } }
      : {}

  const q = input.search?.trim()
  const searchWhere = q
    ? {
        doctor: {
          OR: [
            { firstName: { contains: q, mode: 'insensitive' } },
            { lastName: { contains: q, mode: 'insensitive' } },
            { licenseNumber: { contains: q, mode: 'insensitive' } },
            { user: { email: { contains: q, mode: 'insensitive' } } },
          ],
        },
      }
    : {}

  return {
    currentState: currentStateFilter,
    ...(isTerminal ? {} : { isActive: true }),
    ...assignWhere,
    ...riskWhere,
    ...searchWhere,
  }
}

export interface VerificationProviderStatus {
  visionConfigured: boolean
  deepFaceConfigured: boolean
  saudiLicenseApiConfigured: boolean
  workerSecretConfigured: boolean
}

export function getVerificationProviderStatus(): VerificationProviderStatus {
  return {
    visionConfigured: Boolean(process.env.GOOGLE_CLOUD_VISION_API_KEY),
    deepFaceConfigured: Boolean(process.env.DEEPFACE_SERVICE_URL),
    saudiLicenseApiConfigured: isSaudiLicenseApiConfigured(),
    workerSecretConfigured: Boolean(process.env.WORKER_SECRET),
  }
}

export function compareLicenseValues(
  registeredLicense?: string | null,
  extractedLicense?: string | null,
): 'MATCH' | 'MISMATCH' | 'UNKNOWN' {
  const norm = (v?: string | null) =>
    (v ?? '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase()
  const reg = norm(registeredLicense)
  const ext = norm(extractedLicense)
  if (!reg || !ext) return 'UNKNOWN'
  if (reg === ext || reg.includes(ext) || ext.includes(reg)) return 'MATCH'
  return 'MISMATCH'
}
