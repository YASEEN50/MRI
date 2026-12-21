import { randomUUID } from 'crypto'
import { mkdir, writeFile } from 'fs/promises'
import { join } from 'path'
import { NextRequest } from 'next/server'
import { requireAuth } from '@/infrastructure/auth/providers/role-guard'
import { getStorageProvider, getMissingR2EnvVars } from '@/infrastructure/storage/storage.factory'
import { uploadFile } from '@/lib/storage/r2-client'
import { ok, fail, fromAppError, serverError } from '@/lib/api-response'
import {
  AD_MAX_IMAGE_BYTES,
  detectAdMimeFromBytes,
  getAdMediaExtension,
  isAllowedAdMimeType,
} from '@/lib/ads/media'

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAuth()
    if (!auth.success) return fromAppError(auth.error)

    const formData = await req.formData()
    const file = formData.get('file')
    if (!(file instanceof File)) {
      return fail('يرجى اختيار صورة للرفع', { code: 'BAD_REQUEST', status: 400 })
    }

    if (file.size <= 0) {
      return fail('الملف فارغ', { code: 'BAD_REQUEST', status: 400 })
    }

    if (file.size > AD_MAX_IMAGE_BYTES) {
      return fail('حجم الصورة يتجاوز الحد المسموح (4MB)', {
        code: 'BAD_REQUEST',
        status: 400,
      })
    }

    const buffer = Buffer.from(await file.arrayBuffer())
    const detected = detectAdMimeFromBytes(buffer)
    if (!detected || !isAllowedAdMimeType(detected)) {
      return fail('صيغة الصورة غير مدعومة. المسموح: JPG, PNG, WebP', {
        code: 'BAD_REQUEST',
        status: 400,
      })
    }

    const ext = getAdMediaExtension(detected)
    const filename = `${Date.now()}-${randomUUID()}.${ext}`
    const key = `ads/${filename}`

    if (getStorageProvider() === 'r2') {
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
      return ok({ url: uploaded.url, key: uploaded.key, mediaType: 'IMAGE', mimeType: detected })
    }

    if (process.env.VERCEL === '1') {
      return fail('رفع الصور غير متاح — فعّل STORAGE_PROVIDER=r2 في Vercel', {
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
      mediaType: 'IMAGE',
      mimeType: detected,
    })
  } catch (err) {
    console.error('[POST /api/ads/upload]', err)
    return serverError()
  }
}
