import { randomUUID } from 'crypto'
import { NextRequest } from 'next/server'
import { z } from 'zod'
import { requireAuth } from '@/infrastructure/auth/providers/role-guard'
import { getStorageProvider, getMissingR2EnvVars } from '@/infrastructure/storage/storage.factory'
import { getPresignedUploadUrl } from '@/lib/storage/r2-client'
import { ok, fail, fromAppError, serverError } from '@/lib/api-response'
import {
  AD_ALL_MIME_TYPES,
  getAdMediaExtension,
  getMaxBytesForAdMime,
  isAdVideoMimeType,
} from '@/lib/ads/media'

const Schema = z.object({
  contentType: z.enum(AD_ALL_MIME_TYPES),
  sizeBytes: z.number().int().positive(),
})

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAuth()
    if (!auth.success) return fromAppError(auth.error)

    const body = await req.json()
    const parsed = Schema.safeParse(body)
    if (!parsed.success) {
      return fail('نوع الملف أو حجمه غير مدعوم', { code: 'BAD_REQUEST', status: 400 })
    }

    const { contentType, sizeBytes } = parsed.data
    const maxBytes = getMaxBytesForAdMime(contentType)
    if (sizeBytes > maxBytes) {
      const maxMb = Math.round(maxBytes / (1024 * 1024))
      return fail(`حجم الملف يتجاوز الحد المسموح (${maxMb}MB)`, {
        code: 'BAD_REQUEST',
        status: 400,
      })
    }

    const mediaType = isAdVideoMimeType(contentType) ? 'VIDEO' : 'IMAGE'
    const ext = getAdMediaExtension(contentType)
    const key = `ads/${Date.now()}-${randomUUID()}.${ext}`

    if (getStorageProvider() === 'r2') {
      const missing = getMissingR2EnvVars()
      if (missing.length > 0) {
        return fail(`إعدادات R2 ناقصة: ${missing.join(', ')}`, {
          code: 'SERVICE_UNAVAILABLE',
          status: 503,
        })
      }
      const signed = await getPresignedUploadUrl({
        key,
        contentType,
        expiresInSeconds: 300,
      })
      return ok({
        mode: 'presigned' as const,
        uploadUrl: signed.uploadUrl,
        publicUrl: signed.publicUrl,
        key: signed.key,
        mediaType,
        maxBytes,
        contentType,
      })
    }

    if (process.env.VERCEL === '1') {
      return fail('رفع ملفات الإعلانات غير متاح — فعّل STORAGE_PROVIDER=r2 في Vercel', {
        code: 'SERVICE_UNAVAILABLE',
        status: 503,
      })
    }

    return ok({
      mode: 'local' as const,
      uploadUrl: '/api/ads/upload',
      publicUrl: null,
      key: null,
      mediaType,
      maxBytes,
      contentType,
    })
  } catch (err) {
    console.error('[POST /api/ads/upload-url]', err)
    return serverError()
  }
}
