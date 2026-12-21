import { randomUUID } from 'crypto'
import { prisma } from '@/lib/prisma'
import type { Prisma } from '@prisma/client'
import { FraudDetectionService, computePHash } from '@/lib/verification/fraud.service'
import { evaluateRisk, loadConfigFromDB } from '@/lib/risk-engine'
import type { RiskEngineInput } from '@/lib/risk-engine'
import { collectIntelligence } from '@/lib/fraud-intelligence'
import { readBufferByKey } from '@/lib/storage/production-storage'
import {
  ensureLegacyHumanQueue,
  logVerificationPhase,
  VerificationPipelinePhase,
} from '@/lib/verification/lifecycle'
import {
  analyzeDocumentForensics,
  forensicsFlagReason,
} from '@/lib/verification/document-forensics'

export interface FraudPipelineOutput {
  riskScore: number
  riskLevel: 'LOW' | 'MEDIUM' | 'HIGH'
  flags: string[]
  scannedDocuments: number
}

function mapFaceConfidenceToUnit(confidence: string | null | undefined): number {
  switch ((confidence ?? '').toUpperCase()) {
    case 'HIGH':
      return 0.9
    case 'MEDIUM':
      return 0.65
    case 'LOW':
      return 0.35
    case 'UNDETECTABLE':
      return 0.1
    default: {
      const parsed = Number(confidence)
      return Number.isFinite(parsed) && parsed >= 0 && parsed <= 1 ? parsed : 0.5
    }
  }
}

export async function runFraudScoringForSession(params: {
  sessionId: string
  doctorId: string
  source?: string
}): Promise<FraudPipelineOutput> {
  const { sessionId, doctorId, source = 'fraud-pipeline' } = params
  const fraud = new FraudDetectionService()

  const [doctor, documents] = await Promise.all([
    prisma.doctorProfile.findUnique({
      where: { id: doctorId },
      select: { firstName: true, lastName: true },
    }),
    prisma.verificationDocument.findMany({
      where: { sessionId },
      include: { ocrResult: true },
    }),
  ])

  let hasDuplicateHash = false
  let hasSimilarImage = false
  let maxForensicsScore = 0
  let scannedDocuments = 0

  for (const doc of documents) {
    if (!doc.isProcessed && (doc.docType === 'ID_DOCUMENT' || doc.docType === 'SELFIE' || doc.docType === 'CREDENTIAL' || doc.docType === 'DATAFLOW')) {
      await prisma.verificationDocument.update({
        where: { id: doc.id },
        data: { isProcessed: true },
      }).catch(() => {})
    }

    if (doc.sha256Hash) {
      const result = await fraud.checkExactDuplicate({
        sha256Hash: doc.sha256Hash,
        doctorId,
        imageType: doc.docType,
      })
      if (result.isFlagged) {
        hasDuplicateHash = true
        await fraud.saveCheckResult({ sessionId, doctorId, documentId: doc.id, result })
      }
    }

    try {
      const buffer = await readBufferByKey(doc.storageKey, doc.storageBucket)
      scannedDocuments += 1
      const pHash = await computePHash(buffer)
      await prisma.verificationDocument.update({ where: { id: doc.id }, data: { pHash } })

      const pResult = await fraud.checkVisualDuplicate({ pHash, doctorId, imageType: doc.docType })
      if (pResult.isFlagged) {
        hasSimilarImage = true
        await fraud.saveCheckResult({ sessionId, doctorId, documentId: doc.id, result: pResult })
      }

      await fraud.registerReference({
        doctorId,
        documentId: doc.id,
        imageType: doc.docType,
        pHash,
        sha256Hash: doc.sha256Hash ?? '',
      })

      const forensics = await analyzeDocumentForensics(buffer, doc.mimeType, doc.docType)
      maxForensicsScore = Math.max(maxForensicsScore, forensics.score)
      const forensicsUpdate: {
        forensicsScore: number
        forensicsSignals: Prisma.InputJsonValue
        isFlagged?: boolean
        flagReason?: string
      } = {
        forensicsScore: forensics.score,
        forensicsSignals: forensics.signals as unknown as Prisma.InputJsonValue,
      }
      if (forensics.score >= 40) {
        const reason = forensicsFlagReason(forensics.signals)
        forensicsUpdate.isFlagged = true
        forensicsUpdate.flagReason =
          doc.isFlagged && doc.flagReason && !doc.flagReason.includes(reason)
            ? `${doc.flagReason} · ${reason}`
            : reason
      }
      await prisma.verificationDocument.update({
        where: { id: doc.id },
        data: forensicsUpdate,
      })
    } catch (e) {
      console.error(`[${source}] pHash/forensics failed for doc ${doc.id}:`, e)
    }

    if (doc.docType === 'LICENSE' && doc.ocrResult?.licenseNumber) {
      const lResult = await fraud.checkLicenseDuplicate({
        licenseNumber: doc.ocrResult.licenseNumber,
        doctorId,
      })
      if (lResult.isFlagged) {
        hasDuplicateHash = true
        await fraud.saveCheckResult({ sessionId, doctorId, documentId: doc.id, result: lResult })
      }
    }
  }

  const licenseDoc = documents.find((d: { docType: string }) => d.docType === 'LICENSE')
  const ocrResult = licenseDoc?.ocrResult
  const credentialDocs = documents.filter((d: { docType: string }) => d.docType === 'CREDENTIAL')

  const faceResult = await prisma.faceVerification.findFirst({
    where: { sessionId },
    select: { matchScore: true, confidence: true },
    orderBy: { createdAt: 'desc' },
  }).catch(() => null)

  const session = await prisma.verificationSession.findUnique({
    where: { id: sessionId },
    select: { ipAddress: true, deviceId: true, userId: true },
  }).catch(() => null)

  const intelligence = session?.ipAddress && session?.deviceId
    ? await collectIntelligence(
        {
          userId: session.userId ?? doctorId,
          sessionId,
          ipAddress: session.ipAddress,
          deviceId: session.deviceId,
        },
        { isDuplicateHash: hasDuplicateHash, isSimilarImage: hasSimilarImage },
      ).catch(() => null)
    : null

  const riskInput: RiskEngineInput = {
    doctorProfile: {
      fullName: doctor ? `${doctor.firstName} ${doctor.lastName}`.trim() : 'غير معروف',
    },
    licenseData: {
      extractedName: ocrResult?.extractedName ?? null,
      licenseNumber: ocrResult?.licenseNumber ?? null,
      expiryDate: ocrResult?.expiryDate ? (ocrResult.expiryDate as Date).toISOString() : null,
      ocrConfidence: ocrResult?.confidenceScore ? Number(ocrResult.confidenceScore) : 50,
    },
    faceMatch: {
      similarity: faceResult?.matchScore ?? 50,
      confidence: mapFaceConfidenceToUnit(faceResult?.confidence),
    },
    documents: {
      hasCertificates: credentialDocs.length > 0,
      certificateCount: credentialDocs.length,
    },
    fraudSignals: {
      isDuplicateHash: hasDuplicateHash,
      isSimilarImage: hasSimilarImage,
      ipRisk: intelligence?.signals.ipRisk ?? 'LOW',
      deviceFingerprintRisk: intelligence?.signals.deviceFingerprintRisk ?? 'LOW',
      isSharedDevice: intelligence?.signals.isSharedDevice ?? false,
      rapidAttempts: intelligence?.signals.rapidAttempts ?? false,
      isAutomationSuspected: intelligence?.signals.isAutomationSuspected ?? false,
      isRapidResubmission: intelligence?.signals.isRapidResubmission ?? false,
      maxForensicsScore,
    },
  }

  const config = await loadConfigFromDB()
  const riskResult = evaluateRisk(riskInput, {
    config,
    context: { sessionId, doctorId },
    loggingHook: async (entry) => {
      try {
        const auditSecret = process.env.AUDIT_LOG_SECRET
        if (!auditSecret) return
        const { createHmac } = await import('crypto')
        const id = randomUUID()
        const ts = entry.timestamp
        const hmac = createHmac('sha256', auditSecret)
          .update([id, doctorId, 'RISK_EVALUATION', sessionId, ts].join('|'))
          .digest('hex')
        await prisma.auditLog.create({
          data: {
            id,
            actorId: doctorId,
            actorRole: 'SYSTEM',
            action: 'RISK_EVALUATION',
            targetType: 'verification_session',
            targetId: sessionId,
            payload: {
              inputHash: entry.inputHash,
              riskScore: entry.output.riskScore,
              riskLevel: entry.output.riskLevel,
              flags: entry.output.flags,
              breakdown: entry.output.breakdown,
              configVersion: entry.output.configVersion,
            } as unknown as Prisma.InputJsonValue,
            hmacSignature: hmac,
            createdAt: new Date(ts),
          },
        })
      } catch (e) {
        console.error(`[${source}] AuditLog write failed:`, e)
      }
    },
  })

  const scoreBreakdownData = {
    riskScore: riskResult.riskScore,
    rawScore: riskResult.rawScore,
    flags: riskResult.flags,
    breakdown: riskResult.breakdown,
    categories: riskResult.categories,
    explanation: riskResult.explanation,
    recommendation: riskResult.recommendation,
    adminPriority: riskResult.adminPriority,
    configVersion: riskResult.configVersion,
  }

  await prisma.verificationScore.upsert({
    where: { sessionId },
    update: {
      ocrConfidence: riskInput.licenseData.ocrConfidence,
      faceMatchScore: riskInput.faceMatch.similarity,
      documentClarity: credentialDocs.length > 0 ? 80 : 40,
      fraudRiskScore: (hasDuplicateHash ? 70 : 0) + (hasSimilarImage ? 40 : 0) + (maxForensicsScore >= 40 ? 35 : 0),
      finalScore: riskResult.riskScore,
      riskLevel: riskResult.riskLevel,
      scoreBreakdown: scoreBreakdownData as unknown as Prisma.InputJsonValue,
      algorithmVersion: 'v2',
    },
    create: {
      id: randomUUID(),
      sessionId,
      doctorId,
      ocrConfidence: riskInput.licenseData.ocrConfidence,
      faceMatchScore: riskInput.faceMatch.similarity,
      documentClarity: credentialDocs.length > 0 ? 80 : 40,
      fraudRiskScore: (hasDuplicateHash ? 70 : 0) + (hasSimilarImage ? 40 : 0) + (maxForensicsScore >= 40 ? 35 : 0),
      finalScore: riskResult.riskScore,
      riskLevel: riskResult.riskLevel,
      scoreBreakdown: scoreBreakdownData as unknown as Prisma.InputJsonValue,
      algorithmVersion: 'v2',
    },
  }).catch((e: unknown) => console.error(`[${source}] score save failed:`, e))

  await prisma.verificationSession.updateMany({
    where: {
      id: sessionId,
      currentState: { notIn: ['ADMIN_REVIEW', 'APPROVED', 'REJECTED'] },
    },
    data: { currentState: 'PENDING_HUMAN', updatedAt: new Date() },
  })

  await ensureLegacyHumanQueue(doctorId, { notify: true })

  const doctorName = doctor ? `${doctor.firstName} ${doctor.lastName}`.trim() : 'طبيب'
  const riskReasons: string[] = []
  if (riskResult.riskLevel === 'HIGH') riskReasons.push('مخاطرة عالية')
  if (maxForensicsScore >= 50) riskReasons.push(`forensics ${maxForensicsScore}`)
  if (hasDuplicateHash) riskReasons.push('مستند مكرر')
  if (hasSimilarImage) riskReasons.push('صورة متشابهة')

  if (riskReasons.length > 0) {
    const { notifyAdminsVerificationRiskAlert } = await import('@/lib/notifications/service')
    await notifyAdminsVerificationRiskAlert({
      doctorId,
      sessionId,
      doctorName,
      riskLevel: riskResult.riskLevel,
      riskScore: riskResult.riskScore,
      reasons: riskReasons,
    }).catch((e) => console.error(`[${source}] risk notify failed:`, e))
  }

  logVerificationPhase(VerificationPipelinePhase.PENDING_HUMAN, {
    doctorId,
    sessionId,
    source,
    note: 'fraud_complete → legacy_queue',
  })

  return {
    riskScore: riskResult.riskScore,
    riskLevel: riskResult.riskLevel,
    flags: riskResult.flags,
    scannedDocuments,
  }
}
