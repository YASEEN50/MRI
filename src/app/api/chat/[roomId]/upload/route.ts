import { NextRequest } from 'next/server'
import { requireAuth } from '@/infrastructure/auth/providers/role-guard'
import { ok, fromAppError, serverError, fail } from '@/lib/api-response'
import { getChatRoomForUser } from '@/lib/chat/access'
import { validateFileBuffer } from '@/lib/verification/file-validator'
import type { AllowedMimeType } from '@/core/interfaces/services/file-storage.interface'
import {
  productionStorageBlockedMessage,
  saveUploadedFile,
} from '@/lib/storage/production-storage'

const MAX_BYTES = 5 * 1024 * 1024
const ALLOWED = new Set(['image/jpeg', 'image/png', 'application/pdf'])

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ roomId: string }> },
) {
  try {
    const auth = await requireAuth()
    if (!auth.success) return fromAppError(auth.error)

    const blocked = productionStorageBlockedMessage()
    if (blocked) return fail(blocked, { code: 'BAD_REQUEST', status: 400 })

    const { roomId } = await params
    const room = await getChatRoomForUser(roomId, auth.context.userId, auth.context.role)
    if (!room || room.status !== 'ACTIVE') {
      return fail('الغرفة غير متاحة', { code: 'BAD_REQUEST', status: 400 })
    }

    const form = await req.formData()
    const file = form.get('file')
    if (!(file instanceof File)) {
      return fail('لم يُرفَع ملف', { code: 'BAD_REQUEST', status: 400 })
    }
    if (file.size > MAX_BYTES) {
      return fail('الحد الأقصى 5 ميجابايت', { code: 'BAD_REQUEST', status: 400 })
    }

    const buffer = Buffer.from(await file.arrayBuffer())
    const validation = validateFileBuffer(buffer)
    if (!validation.valid || !validation.mimeType || !ALLOWED.has(validation.mimeType)) {
      return fail(validation.error ?? 'نوع الملف غير مدعوم (jpg, png, pdf)', { code: 'BAD_REQUEST', status: 400 })
    }

    const mimeType = validation.mimeType as AllowedMimeType
    const url = await saveUploadedFile(buffer, {
      folder: 'chat',
      mimeType,
      filename: roomId.slice(0, 8),
    })

    return ok({ fileUrl: url, fileType: mimeType })
  } catch (err) {
    console.error('[POST /api/chat/[roomId]/upload]', err)
    return serverError()
  }
}
