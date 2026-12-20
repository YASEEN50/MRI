import { NextRequest } from 'next/server'
import { z } from 'zod'
import { requireAdminPermission, ADMIN_PERMISSION_KEYS } from '@/lib/admin/permissions'
import { prisma } from '@/lib/prisma'
import type { Prisma } from '@prisma/client'
import { ok, fromAppError, serverError, fail } from '@/lib/api-response'
import { readBufferByKey } from '@/lib/storage/production-storage'
import { OcrService } from '@/lib/verification/ocr.service'
import { getFaceService } from '@/lib/verification/face.service'
import { runFraudScoringForSession } from '@/lib/verification/fraud-pipeline'

export const runtime = 'nodejs'
export const maxDuration = 60

const Schema = z.object({
  sessionId: z.string().uuid(),
})

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAdminPermission(ADMIN_PERMISSION_KEYS.canViewVerification)
    if (!auth.success) return fromAppError(auth.error)

    const parsed = Schema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) return fail('sessionId غير صالح', { code: 'BAD_REQUEST', status: 400 })

    const { sessionId } = parsed.data
    const session = await prisma.verificationSession.findUnique({
      where: { id: sessionId },
      include: {
        doctor: { select: { id: true, firstName: true, lastName: true } },
        documents: { include: { ocrResult: true }, orderBy: { createdAt: 'asc' } },
        faceVerifications: { orderBy: { createdAt: 'desc' }, take: 1 },
      },
    })
    if (!session) return fail('الجلسة غير موجودة', { code: 'NOT_FOUND', status: 404 })

    const doctorName = session.doctor
      ? `${session.doctor.firstName} ${session.doctor.lastName}`.trim()
      : 'Doctor'

    let ocrRan = false
    let faceRan = false
    const warnings: string[] = []

    const licenseDoc = session.documents.find((d: any) => d.docType === 'LICENSE')
    if (licenseDoc && !licenseDoc.ocrResult) {
      if (process.env.GOOGLE_CLOUD_VISION_API_KEY) {
        try {
          const buf = await readBufferByKey(licenseDoc.storageKey, licenseDoc.storageBucket)
          const ocrService = new OcrService()
          const ocrResult = await ocrService.processImage({
            imageBuffer: buf,
            doctorName,
            mimeType: licenseDoc.mimeType,
          })
          await prisma.$transaction(async (tx: any) => {
            await tx.ocrResult.create({
              data: {
                documentId: licenseDoc.id,
                sessionId,
                extractedName: ocrResult.extractedData.name,
                licenseNumber: ocrResult.extractedData.licenseNumber,
                specialty: ocrResult.extractedData.specialty,
                expiryDate: ocrResult.extractedData.expiryDate
                  ? new Date(ocrResult.extractedData.expiryDate)
                  : null,
                confidenceScore: ocrResult.confidenceScore,
                nameMatchScore: ocrResult.nameMatchScore,
                nameMatchStatus: ocrResult.nameMatchStatus,
                rawText: ocrResult.rawText,
              },
            })
            await tx.verificationDocument.update({
              where: { id: licenseDoc.id },
              data: { isProcessed: true },
            })
          })
          ocrRan = true
        } catch (err) {
          warnings.push(`OCR: ${err instanceof Error ? err.message : 'فشل'}`)
        }
      } else {
        warnings.push('GOOGLE_CLOUD_VISION_API_KEY غير مضبوط — تم تخطي OCR')
      }
    }

    const selfieDoc = session.documents.find((d: any) => d.docType === 'SELFIE')
    const idDoc = session.documents.find((d: any) => d.docType === 'ID_DOCUMENT')
    if (selfieDoc && idDoc && (!session.faceVerifications || session.faceVerifications.length === 0)) {
      try {
        const [selfieBuf, idBuf] = await Promise.all([
          readBufferByKey(selfieDoc.storageKey, selfieDoc.storageBucket),
          readBufferByKey(idDoc.storageKey, idDoc.storageBucket),
        ])
        const faceRes = await getFaceService().compare(selfieBuf, idBuf)
        await prisma.faceVerification.create({
          data: {
            sessionId,
            doctorId: session.doctorId,
            selfieDocId: selfieDoc.id,
            idDocId: idDoc.id,
            matchScore: faceRes.score,
            confidence: faceRes.confidence,
            facesDetected: faceRes.facesDetected,
            serviceUsed: faceRes.serviceUsed,
            rawResponse: (faceRes.details ?? {}) as Prisma.InputJsonValue,
          },
        })
        await prisma.verificationDocument.updateMany({
          where: { id: { in: [selfieDoc.id, idDoc.id] } },
          data: { isProcessed: true },
        })
        faceRan = true
      } catch (err) {
        warnings.push(`Face: ${err instanceof Error ? err.message : 'فشل'}`)
      }
    }

    const fraudOut = await runFraudScoringForSession({
      sessionId,
      doctorId: session.doctorId,
      source: 'admin-recheck',
    })

    return ok({
      ocrRan,
      faceRan,
      warnings,
      ...fraudOut,
      message: 'تم إعادة تشغيل الفحص الآلي وتحديث درجة المخاطرة بنجاح',
    })
  } catch (err) {
    console.error('[POST /api/admin/verification-v2/recheck]', err)
    return serverError()
  }
}
