import { prisma } from '@/lib/prisma'

export const DEFAULT_PLATFORM_FEE_RATE = 0.05
export const DEFAULT_MIN_DOCTOR_WITHDRAWAL_PI = 1

export const PLATFORM_CONFIG_KEYS = {
  platformFeeRate: 'platform_fee_rate',
  minDoctorWithdrawalPi: 'min_doctor_withdrawal_pi',
  platformAnnouncement: 'platform_announcement',
  maintenanceNoticeEnabled: 'maintenance_notice_enabled',
} as const

export interface PlatformConfigData {
  platformFeeRate: number
  minDoctorWithdrawalPi: number
  platformAnnouncement: string
  maintenanceNoticeEnabled: boolean
}

export function clampPlatformFeeRate(raw: unknown): number {
  const n = typeof raw === 'number' ? raw : Number(raw)
  if (!Number.isFinite(n)) return DEFAULT_PLATFORM_FEE_RATE
  return Math.round(Math.min(0.3, Math.max(0, n)) * 10000) / 10000
}

export function clampMinWithdrawalPi(raw: unknown): number {
  const n = typeof raw === 'number' ? raw : Number(raw)
  if (!Number.isFinite(n)) return DEFAULT_MIN_DOCTOR_WITHDRAWAL_PI
  return Math.round(Math.min(1000, Math.max(0.1, n)) * 10000) / 10000
}

export async function getPlatformConfig(): Promise<PlatformConfigData> {
  try {
    const keys = Object.values(PLATFORM_CONFIG_KEYS)
    const rows = await prisma.systemConfig.findMany({ where: { key: { in: keys } } })
    const map = new Map<string, string>((rows as Array<{ key: string; value: string }>).map((r) => [r.key, r.value]))
    return {
      platformFeeRate: clampPlatformFeeRate(map.get(PLATFORM_CONFIG_KEYS.platformFeeRate) ?? DEFAULT_PLATFORM_FEE_RATE),
      minDoctorWithdrawalPi: clampMinWithdrawalPi(map.get(PLATFORM_CONFIG_KEYS.minDoctorWithdrawalPi) ?? DEFAULT_MIN_DOCTOR_WITHDRAWAL_PI),
      platformAnnouncement: map.get(PLATFORM_CONFIG_KEYS.platformAnnouncement) ?? '',
      maintenanceNoticeEnabled: map.get(PLATFORM_CONFIG_KEYS.maintenanceNoticeEnabled) === 'true',
    }
  } catch {
    return {
      platformFeeRate: DEFAULT_PLATFORM_FEE_RATE,
      minDoctorWithdrawalPi: DEFAULT_MIN_DOCTOR_WITHDRAWAL_PI,
      platformAnnouncement: '',
      maintenanceNoticeEnabled: false,
    }
  }
}

export async function savePlatformConfig(input: Partial<PlatformConfigData>): Promise<PlatformConfigData> {
  const current = await getPlatformConfig()
  const next: PlatformConfigData = {
    platformFeeRate: input.platformFeeRate !== undefined ? clampPlatformFeeRate(input.platformFeeRate) : current.platformFeeRate,
    minDoctorWithdrawalPi: input.minDoctorWithdrawalPi !== undefined ? clampMinWithdrawalPi(input.minDoctorWithdrawalPi) : current.minDoctorWithdrawalPi,
    platformAnnouncement: input.platformAnnouncement !== undefined ? input.platformAnnouncement.trim().slice(0, 500) : current.platformAnnouncement,
    maintenanceNoticeEnabled: input.maintenanceNoticeEnabled !== undefined ? Boolean(input.maintenanceNoticeEnabled) : current.maintenanceNoticeEnabled,
  }
  const pairs: Array<[string, string, string]> = [
    [PLATFORM_CONFIG_KEYS.platformFeeRate, String(next.platformFeeRate), 'نسبة عمولة المنصة من المدفوعات'],
    [PLATFORM_CONFIG_KEYS.minDoctorWithdrawalPi, String(next.minDoctorWithdrawalPi), 'الحد الأدنى لسحب الطبيب بعملة Pi'],
    [PLATFORM_CONFIG_KEYS.platformAnnouncement, next.platformAnnouncement, 'إعلان عام للمنصة'],
    [PLATFORM_CONFIG_KEYS.maintenanceNoticeEnabled, String(next.maintenanceNoticeEnabled), 'تفعيل تنبيه الصيانة'],
  ]
  await Promise.all(
    pairs.map(([key, value, description]) =>
      prisma.systemConfig.upsert({ where: { key }, update: { value, description }, create: { key, value, description } }),
    ),
  )
  return next
}
