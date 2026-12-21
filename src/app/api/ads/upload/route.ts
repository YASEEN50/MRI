import { randomUUID } from 'crypto'
import { mkdir, writeFile } from 'fs/promises'
import { join } from 'path'
import { NextRequest } from 'next/server'
import { requireAuth } from '@/infrastructure/auth/providers/role-guard'
import { getStorageProvider, getMissingR2EnvVars } from '@/infrastructure/storage/storage.factory'
import { uploadFile } from '@/lib/storage/r2-client'
import { ok, fail, fromAppError, serverError } from '@/lib/api-response'
import {
  AD_MAX_SERVER_FALLBACK_BYTES,
  detectAdMimeFromBytes,
  getAdMediaExtension,
  getMaxBytesForAdMime,
  isAdVideoMimeType,
  isAllowedAdMimeType,
} from '@/lib/ads/media'

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAuth()
    if (!auth.success) return fromAppError(auth.error)

    const formData = await req.formData()
    const file = formData.get('file')
    if (!(file instanceof File)) {
      return fail('يرجى اختيار ملف للرفع', { code: 'BAD_REQUEST', status: 400 })
    }

    if (file.size <= 0) {
      return fail('الملف فارغ', { code: 'BAD_REQUEST', status: 400 })
    }

    const isR2 = getStorageProvider() === 'r2'
    if (process.env.VERCEL === '1' && file.size > AD_MAX_SERVER_FALLBACK_BYTES) {
      return fail('الملفات الأكبر من 4MB تحتاج رفعاً مباشراً إلى R2 (تحقق من إعدادات CORS على الـ bucket)', {
        code: 'BAD_REQUEST',
        status: 400,
      })
    }

    const buffer = Buffer.from(await file.arrayBuffer())
    const detected = detectAdMimeFromBytes(buffer)
    if (!detected || !isAllowedAdMimeType(detected)) {
      return fail('صيغة الملف غير مدعومة. المسموح: JPG, PNG, WebP, MP4, WebM', {
        code: 'BAD_REQUEST',
        status: 400,
      })
    }

    const maxBytes = getMaxBytesForAdMime(detected)
    if (buffer.byteLength > maxBytes) {
      const maxMb = Math.round(maxBytes / (1024 * 1024))
      return fail(`حجم الملف يتجاوز الحد المسموح (${maxMb}MB)`, {
        code: 'BAD_REQUEST',
        status: 400,
      })
    }

    const ext = getAdMediaExtension(detected)
    const filename = `${Date.now()}-${randomUUID()}.${ext}`
    const key = `ads/${filename}`
    const mediaType = isAdVideoMimeType(detected) ? 'VIDEO' : 'IMAGE'

    if (isR2) {
      const missing = getMissingR2EnvVars()
      if (missing.length > 0) {
        return fail(`إعدادات R2 ناقصة: ${missing.join(', ')}`, {
          code: 'SERVICE_UNAVAILABLE',
          status: 503,
        })
      }
      const uploaded = await uploadFile({
        key,
        body: buffer,
        contentType: detected,
      })
      return ok({ url: uploaded.url, key: uploaded.key, mediaType, mimeType: detected })
    }

    if (process.env.VERCEL === '1') {
      return fail('رفع الملفات غير متاح — فعّل STORAGE_PROVIDER=r2 في Vercel', {
        code: 'SERVICE_UNAVAILABLE',
        status: 503,
      })
    }

    const dir = join(process.cwd(), '.local-storage', 'ads')
    await mkdir(dir, { recursive: true })
    await writeFile(join(dir, filename), buffer)

    return ok({
      url: `/api/ads/media/${filename}`,
      key,
      mediaType,
      mimeType: detected,
    })
  } catch (err) {
    console.error('[POST /api/ads/upload]', err)
    return serverError()
  }
}
