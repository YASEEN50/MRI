export const DEFAULT_BOOKING_TIMEZONE = 'Asia/Riyadh'

export const COUNTRY_TIMEZONES: Record<string, string> = {
  SA: 'Asia/Riyadh',
  AE: 'Asia/Dubai',
  KW: 'Asia/Kuwait',
  QA: 'Asia/Qatar',
  BH: 'Asia/Bahrain',
  OM: 'Asia/Muscat',
  YE: 'Asia/Aden',
  JO: 'Asia/Amman',
  LB: 'Asia/Beirut',
  SY: 'Asia/Damascus',
  IQ: 'Asia/Baghdad',
  PS: 'Asia/Gaza',
  EG: 'Africa/Cairo',
  SD: 'Africa/Khartoum',
  LY: 'Africa/Tripoli',
  TN: 'Africa/Tunis',
  DZ: 'Africa/Algiers',
  MA: 'Africa/Casablanca',
  TR: 'Europe/Istanbul',
  DE: 'Europe/Berlin',
  FR: 'Europe/Paris',
  ES: 'Europe/Madrid',
  IT: 'Europe/Rome',
  GB: 'Europe/London',
  NL: 'Europe/Amsterdam',
  CH: 'Europe/Zurich',
  AT: 'Europe/Vienna',
  SE: 'Europe/Stockholm',
  RU: 'Europe/Moscow',
  US: 'America/New_York',
  CA: 'America/Toronto',
  BR: 'America/Sao_Paulo',
  MX: 'America/Mexico_City',
  IN: 'Asia/Kolkata',
  PK: 'Asia/Karachi',
  BD: 'Asia/Dhaka',
  CN: 'Asia/Shanghai',
  JP: 'Asia/Tokyo',
  KR: 'Asia/Seoul',
  MY: 'Asia/Kuala_Lumpur',
  SG: 'Asia/Singapore',
  ID: 'Asia/Jakarta',
  TH: 'Asia/Bangkok',
  AU: 'Australia/Sydney',
  NG: 'Africa/Lagos',
  KE: 'Africa/Nairobi',
  ZA: 'Africa/Johannesburg',
}

export function getCountryTimezone(countryCode?: string | null): string | null {
  if (!countryCode) return null
  const normalized = countryCode.trim().toUpperCase()
  return COUNTRY_TIMEZONES[normalized] ?? null
}

export function getBrowserTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  } catch {
    return 'UTC'
  }
}

export function getTimezoneOffsetMinutes(date: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    timeZoneName: 'shortOffset',
    hour: '2-digit',
  }).formatToParts(date)
  const label = parts.find((p) => p.type === 'timeZoneName')?.value ?? 'GMT'
  if (label === 'GMT' || label === 'UTC') return 0
  const m = label.match(/^GMT([+-])(\d{1,2})(?::(\d{2}))?$/)
  if (!m) return 0
  const sign = m[1] === '-' ? -1 : 1
  return sign * (Number(m[2]) * 60 + Number(m[3] ?? 0))
}

export function formatOffsetLabel(minutes: number): string {
  const sign = minutes >= 0 ? '+' : '-'
  const abs = Math.abs(minutes)
  const h = Math.floor(abs / 60)
  const m = abs % 60
  return m > 0 ? `GMT${sign}${h}:${String(m).padStart(2, '0')}` : `GMT${sign}${h}`
}

export function formatTimeInZone(date: Date, locale: string, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat(locale, {
      hour: '2-digit',
      minute: '2-digit',
      timeZone,
    }).format(date)
  } catch {
    return date.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })
  }
}

export function formatDiffHoursLabel(diffMinutes: number): string | null {
  if (diffMinutes === 0) return null
  const sign = diffMinutes > 0 ? '+' : '-'
  const abs = Math.abs(diffMinutes)
  const h = Math.floor(abs / 60)
  const m = abs % 60
  return m > 0 ? `${sign}${h}h ${m}m` : `${sign}${h}h`
}

export interface CrossBorderTimeComparison {
  viewerTime: string
  viewerZone: string
  viewerOffset: string
  targetTime: string
  targetZone: string
  targetOffset: string
  isDifferentOffset: boolean
  diffLabel: string | null
}

export function compareAppointmentTimezones(params: {
  scheduledAt: Date | string
  locale: string
  targetCountry?: string | null
  targetZone?: string | null
  viewerZone?: string
}): CrossBorderTimeComparison | null {
  const date = typeof params.scheduledAt === 'string' ? new Date(params.scheduledAt) : params.scheduledAt
  if (Number.isNaN(date.getTime())) return null

  const viewerZone = params.viewerZone ?? getBrowserTimezone()
  const resolvedTargetZone = params.targetZone ?? getCountryTimezone(params.targetCountry)
  if (!resolvedTargetZone) return null

  const viewerMin = getTimezoneOffsetMinutes(date, viewerZone)
  const targetMin = getTimezoneOffsetMinutes(date, resolvedTargetZone)
  const diffMin = targetMin - viewerMin

  return {
    viewerTime: formatTimeInZone(date, params.locale, viewerZone),
    viewerZone,
    viewerOffset: formatOffsetLabel(viewerMin),
    targetTime: formatTimeInZone(date, params.locale, resolvedTargetZone),
    targetZone: resolvedTargetZone,
    targetOffset: formatOffsetLabel(targetMin),
    isDifferentOffset: diffMin !== 0,
    diffLabel: formatDiffHoursLabel(diffMin),
  }
}
