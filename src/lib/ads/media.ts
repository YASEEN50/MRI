// src/lib/ads/media.ts — Shared validation & helpers for image-only ad assets

export const AD_IMAGE_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const
export const AD_ALL_MIME_TYPES = AD_IMAGE_MIME_TYPES

export type AdImageMimeType = (typeof AD_IMAGE_MIME_TYPES)[number]
export type AdMediaMimeType = AdImageMimeType

export const AD_MAX_IMAGE_BYTES = 4 * 1024 * 1024 // 4MB (safe for direct Vercel serverless upload)

export const AD_BANNER_THEMES = ['amber', 'emerald', 'sky', 'violet'] as const
export type AdBannerTheme = (typeof AD_BANNER_THEMES)[number]

const MIME_TO_EXT: Record<AdMediaMimeType, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
}

export function isAllowedAdMimeType(mime: string): mime is AdMediaMimeType {
  return (AD_ALL_MIME_TYPES as readonly string[]).includes(mime)
}

export function getMaxBytesForAdMime(_mime: AdMediaMimeType): number {
  return AD_MAX_IMAGE_BYTES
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
    return /^\/api\/ads\/media\/[a-zA-Z0-9._-]+\.(jpg|jpeg|png|webp)$/i.test(trimmed)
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
  return /^ads\/[a-zA-Z0-9._-]+\.(jpg|jpeg|png|webp)$/i.test(key)
}

/** Verify actual image magic bytes so spoofed MIME headers are rejected. */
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
