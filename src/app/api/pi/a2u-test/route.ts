import { NextRequest, NextResponse } from 'next/server'
import PiNetwork from 'pi-backend'
import { prisma } from '@/lib/prisma'
import { getClientIp } from '@/lib/request-ip'
import { rateLimit } from '@/lib/rate-limit'
import { getPiNetworkApiKey } from '@/lib/pi/pi-api-key'
import { getPiWalletPrivateSeed } from '@/lib/pi/a2u-payout'
import { verifyPiAccessToken } from '@/lib/pi/verify-access-token'
import {
  A2U_TEST_AMOUNT,
  decideA2UTestClaim,
  isA2UTestEnabled,
  isAllowedA2UTestHost,
  isMissingWalletScopeError,
  type A2UTestClaimStatus,
} from '@/lib/pi/a2u-test'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const GENERIC_ERROR = 'تعذر إرسال الدفعة التجريبية الآن. حاول لاحقًا.'

function fail(status: number, error: string) {
  return NextResponse.json({ ok: false, error }, { status })
}

/**
 * Temporary Testnet A2U checklist probe. See src/lib/pi/a2u-test.ts.
 * Reuses the aligned Testnet API key and app-wallet seed already in Vercel;
 * introduces no new key/seed variables. Never touches other payments.
 */
export async function POST(req: NextRequest) {
  if (!isA2UTestEnabled()) return fail(403, 'غير مفعّل.')
  if (!isAllowedA2UTestHost(req.headers.get('host'))) {
    return fail(403, 'غير متاح على هذا النطاق.')
  }

  const rl = rateLimit({
    key: `a2u-test:${getClientIp(req)}`,
    limit: 5,
    windowMs: 15 * 60 * 1000,
  })
  if (!rl.success) return fail(429, 'محاولات كثيرة. انتظر قليلًا.')

  let accessToken = ''
  try {
    const body = (await req.json()) as { accessToken?: unknown }
    if (typeof body.accessToken === 'string') accessToken = body.accessToken
  } catch {
    return fail(400, GENERIC_ERROR)
  }
  if (!accessToken) return fail(401, 'سجّل الدخول عبر Pi أولًا.')

  // Recipient is the verified token owner only; uid is never client-sent.
  const me = await verifyPiAccessToken(accessToken)
  if (!me) return fail(401, 'سجّل الدخول عبر Pi أولًا.')
  // No walletAddress gate here: /v2/me does not reliably return it even
  // when granted. Pi checks the wallet_address grant itself when the A2U
  // payment is created by uid and refuses with missing_scope otherwise.

  const apiKey = getPiNetworkApiKey()
  const seed = getPiWalletPrivateSeed()
  if (!apiKey || !seed) {
    console.error('[a2u-test] Pi API key or wallet seed not configured')
    return fail(500, GENERIC_ERROR)
  }

  // Reserve this uid's slot atomically: unique piUid + advisory lock so the
  // five-payment cap cannot be raced past.
  let claimId: string
  try {
    const reserved = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(727272)`
      const existing = await tx.a2UTestClaim.findUnique({
        where: { piUid: me.uid },
      })
      const activeCount = await tx.a2UTestClaim.count({
        where: { status: { in: ['PENDING', 'SUCCEEDED'] } },
      })
      const decision = decideA2UTestClaim(
        (existing?.status as A2UTestClaimStatus | undefined) ?? null,
        activeCount,
      )
      if (decision.action !== 'allow') return { decision, id: null }
      const row = existing
        ? await tx.a2UTestClaim.update({
            where: { id: existing.id },
            data: { status: 'PENDING', piPaymentId: null, txid: null },
          })
        : await tx.a2UTestClaim.create({
            data: { piUid: me.uid, status: 'PENDING' },
          })
      return { decision, id: row.id }
    })
    if (reserved.decision.action === 'already-succeeded') {
      return fail(409, 'استلمت الدفعة التجريبية من قبل.')
    }
    if (reserved.decision.action === 'in-progress') {
      return fail(409, 'دفعتك التجريبية قيد التنفيذ.')
    }
    if (reserved.decision.action === 'limit-reached' || !reserved.id) {
      return fail(409, 'اكتمل عدد الدفعات التجريبية.')
    }
    claimId = reserved.id
  } catch (err) {
    console.error('[a2u-test] reservation failed', err)
    return fail(500, GENERIC_ERROR)
  }

  const pi = new PiNetwork(apiKey, seed)
  let piPaymentId: string | undefined
  let txid: string | undefined
  try {
    piPaymentId = await pi.createPayment({
      amount: A2U_TEST_AMOUNT,
      memo: 'MRI testnet A2U checklist',
      metadata: { purpose: 'a2u-test' },
      uid: me.uid,
    })
    await prisma.a2UTestClaim.update({
      where: { id: claimId },
      data: { piPaymentId },
    })
    txid = await pi.submitPayment(piPaymentId)
    await prisma.a2UTestClaim.update({
      where: { id: claimId },
      data: { txid },
    })
    await pi.completePayment(piPaymentId, txid)
    await prisma.a2UTestClaim.update({
      where: { id: claimId },
      data: { status: 'SUCCEEDED' },
    })
    return NextResponse.json({ ok: true, txid })
  } catch (err) {
    console.error('[a2u-test] payment failed', err)
    // If the blockchain transaction was submitted, keep the claim PENDING
    // with its txid: money may have moved, so a retry must not double-pay.
    // It can be completed manually from the recorded piPaymentId/txid.
    if (!txid) {
      await prisma.a2UTestClaim
        .update({ where: { id: claimId }, data: { status: 'FAILED' } })
        .catch(() => undefined)
    }
    if (!piPaymentId && isMissingWalletScopeError(err)) {
      return fail(
        403,
        'لم تمنح التطبيق صلاحية عنوان المحفظة بعد. أعد فتح الصفحة ووافق على الصلاحية عند طلبها.',
      )
    }
    return fail(500, GENERIC_ERROR)
  }
}
