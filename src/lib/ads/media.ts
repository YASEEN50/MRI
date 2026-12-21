// src/lib/ads/media.ts — Shared validation & helpers for ad images and short videos

export const AD_IMAGE_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const
export const AD_VIDEO_MIME_TYPES = ['video/mp4', 'video/webm'] as const
export const AD_ALL_MIME_TYPES = [...AD_IMAGE_MIME_TYPES, ...AD_VIDEO_MIME_TYPES] as const

export type AdImageMimeType = (typeof AD_IMAGE_MIME_TYPES)[number]
export type AdVideoMimeType = (typeof AD_VIDEO_MIME_TYPES)[number]
export type AdMediaMimeType = (typeof AD_ALL_MIME_TYPES)[number]

export const AD_MAX_IMAGE_BYTES = 5 * 1024 * 1024 // 5MB
export const AD_MAX_VIDEO_BYTES = 15 * 1024 * 1024 // 15MB
export const AD_MAX_SERVER_FALLBACK_BYTES = 4 * 1024 * 1024 // 4MB safe for Vercel serverless body
export const AD_MAX_VIDEO_DURATION_SEC = 20

export const AD_BANNER_THEMES = ['amber', 'emerald', 'sky', 'violet'] as const
export type AdBannerTheme = (typeof AD_BANNER_THEMES)[number]

const MIME_TO_EXT: Record<AdMediaMimeType, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'video/mp4': 'mp4',
  'video/webm': 'webm',
}

export function isAllowedAdMimeType(mime: string): mime is AdMediaMimeType {
  return (AD_ALL_MIME_TYPES as readonly string[]).includes(mime)
}

export function isAdVideoMimeType(mime: string): mime is AdVideoMimeType {
  return (AD_VIDEO_MIME_TYPES as readonly string[]).includes(mime)
}

export function getMaxBytesForAdMime(mime: AdMediaMimeType): number {
  return isAdVideoMimeType(mime) ? AD_MAX_VIDEO_BYTES : AD_MAX_IMAGE_BYTES
}

export function getAdMediaExtension(mime: AdMediaMimeType): string {
  return MIME_TO_EXT[mime]
}

export function sanitizeBannerTheme(value: string | null | undefined): AdBannerTheme {
  if (value && (AD_BANNER_THEMES as readonly string[]).includes(value)) {
    return value as AdBannerTheme
  }
  return 'amber'
}

export function isValidAdMediaUrl(raw: string | null | undefined): boolean {
  if (!raw) return false
  const trimmed = raw.trim()
  if (!trimmed || trimmed.length > 500) return false
  if (trimmed.startsWith('/api/ads/media/')) {
    return /^\/api\/ads\/media\/[a-zA-Z0-9._-]+\.(jpg|jpeg|png|webp|mp4|webm)$/i.test(trimmed)
  }
  try {
    const parsed = new URL(trimmed)
    return parsed.protocol === 'https:' || parsed.protocol === 'http:'
  } catch {
    return false
  }
}

export function isSafeAdMediaKey(key: string | null | undefined): boolean {
  if (!key) return false
  return /^ads\/[a-zA-Z0-9._-]+\.(jpg|jpeg|png|webp|mp4|webm)$/i.test(key)
}

/** Verify actual file magic bytes so spoofed MIME headers are rejected. */
export function detectAdMimeFromBytes(buf: Buffer): AdMediaMimeType | null {
  if (buf.length < 12) return null

  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'image/jpeg'
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return 'image/png'
  }

  // WebP: RIFF....WEBP
  if (
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp'
  }

  // MP4: ....ftyp
  if (buf.subarray(4, 8).toString('ascii') === 'ftyp') {
    return 'video/mp4'
  }

  // WebM (EBML): 1A 45 DF A3
  if (buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) {
    return 'video/webm'
  }

  return null
}

export function getBannerThemeClasses(theme: string | null | undefined): {
  bar: string
  border: string
  badge: string
  dot: string
  accentText: string
  cta: string
  cardBorder: string
} {
  switch (sanitizeBannerTheme(theme)) {
    case 'emerald':
      return {
        bar: 'from-emerald-950/95 via-teal-900/95 to-emerald-950/95',
        border: 'border-emerald-400/30',
        badge: 'bg-emerald-400/20 text-emerald-200 border-emerald-300/30',
        dot: 'bg-emerald-300',
        accentText: 'text-emerald-200',
        cta: 'bg-emerald-400 text-slate-950 hover:bg-emerald-300',
        cardBorder: 'border-emerald-500/25 hover:border-emerald-400/45',
      }
    case 'sky':
      return {
        bar: 'from-sky-950/95 via-blue-900/95 to-cyan-950/95',
        border: 'border-sky-400/30',
        badge: 'bg-sky-400/20 text-sky-200 border-sky-300/30',
        dot: 'bg-sky-300',
        accentText: 'text-sky-200',
        cta: 'bg-sky-400 text-slate-950 hover:bg-sky-300',
        cardBorder: 'border-sky-500/25 hover:border-sky-400/45',
      }
    case 'violet':
      return {
        bar: 'from-violet-950/95 via-purple-900/95 to-fuchsia-950/95',
        border: 'border-violet-400/30',
        badge: 'bg-violet-400/20 text-violet-200 border-violet-300/30',
        dot: 'bg-violet-300',
        accentText: 'text-violet-200',
        cta: 'bg-violet-300 text-slate-950 hover:bg-violet-200',
        cardBorder: 'border-violet-500/25 hover:border-violet-400/45',
      }
    case 'amber':
    default:
      return {
        bar: 'from-amber-950/95 via-orange-900/90 to-amber-950/95',
        border: 'border-amber-400/35',
        badge: 'bg-amber-400/20 text-amber-200 border-amber-300/35',
        dot: 'bg-amber-300',
        accentText: 'text-amber-200',
        cta: 'bg-amber-400 text-slate-950 hover:bg-amber-300',
        cardBorder: 'border-amber-500/25 hover:border-amber-400/45',
      }
  }
}
