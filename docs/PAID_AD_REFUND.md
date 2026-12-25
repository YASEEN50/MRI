# Paid-ad rejection refund

Owner decision (2026-12-23): "عندما يتم رفض الاعلان ترجع الاموال لصاحبها"
— when an ad is rejected in review, the money returns to its owner.

## Rule

- Ads are paid before review (`PENDING_PAYMENT` → payment →
  `PENDING_REVIEW`). Rejecting a paid ad from the review queue
  (`POST /api/admin/ads`, action `reject`, used by both the owner and
  admin ad pages) refunds the **full paid amount** to the advertiser
  automatically. No platform fee is deducted: the refund transaction
  row carries `platformFee = -amount`, reversing the fee recorded at
  payment, so the platform earns nothing from a rejected ad. Owner
  finance ad revenue is net of completed ad refunds.
- Payout route mirrors appointment refunds: Pi A2U to the
  advertiser's wallet; if that is unavailable, credit balance (client
  `piCreditBalance`, or a doctor advertiser's `piBalance`).
- The advertiser is notified with the rejection reason and the refund
  outcome (`PAID_AD_REJECTED_REFUNDED` / `..._REFUND_PENDING` /
  `..._REFUND_FAILED`).

## Idempotency and failure

- `paid_advertisements.refundStatus` (`NONE`/`PENDING`/`COMPLETED`/
  `FAILED`) is claimed atomically together with the rejection, and an
  existing `PAID_AD_REFUND` transaction row is checked before paying,
  so concurrent or repeated rejects never refund twice.
- If neither wallet nor credit is available, the ad is left
  `refundStatus = FAILED` with `refundFailureReason`, the advertiser
  and owners are notified, and the review pages show the failed state
  with a retry button (`action: 'retry_refund'`). Ads rejected before
  this rule existed (`REJECTED` + `NONE` + paid) can be refunded the
  same way.
- Only review-queue ads can be rejected from review; a published or
  expired ad cannot be rejected (and refunded) through this path.

## Deployment

Migration `20261223160000_paid_ad_rejection_refund` adds the refund
columns. It must be applied before/with deploying this code, together
with the earlier referral migrations (`20261223130000`,
`20261223140000`, `20261223150000`), because the current Vercel build
does not run migrations; otherwise ad review queries fail on the
missing columns.

## Production A2U completion (2026-12-23 fix)

In production, creating an A2U payment does not move coins by itself:
the owner must send the exact amount from the app wallet to the
advertiser, then enter the blockchain txid in the pending-refunds
queue (`/owner/patient-refunds`, also admin) to complete the Pi
payment. Paid-ad, appointment and instant-consult pending refunds now
share that queue, owners are notified when a refund enters it, and the
advertiser sees the pending/completed state under "My ads" on
`/advertise`. A pending claim without a Pi payment id is retryable
from ad review instead of being stuck forever. Coins have not arrived
until the txid completion succeeds; credit fallback is labeled as
credit, never as wallet arrival.

## Automatic refund on rejection (2026-12-23)

Owner rule: refund must be automatic immediately on rejection (and on
paid appointment cancellation), with no manual owner transfer or txid.

Official Pi A2U flow (pi-apps/pi-nodejs, `pi-backend`): initialize with
the app API key AND the app wallet private seed, then
`createPayment -> submitPayment` (signs and submits the blockchain
transaction) `-> completePayment`. The API key alone can only create a
pending payment; it cannot move coins.

Implemented: `sendA2UPayout` now submits and completes on-chain
immediately when `PI_WALLET_PRIVATE_SEED` is configured on the server,
serialized one-at-a-time (Pi sequence numbers). Pending refunds can be
auto-completed from the owner queue without a txid. Manual txid entry
remains only as fallback.

**Required one-time owner step to activate:** in Vercel Production env
add `PI_WALLET_PRIVATE_SEED` = private seed of the app wallet from Pi
Developer Portal, then redeploy. Never send the seed in chat. Prefer a
dedicated app wallet holding only operational refund funds. Until this
is set, refunds stay pending and the UI/API say automatic refund is not
activated instead of promising it.

## Testnet vs mainnet wallet (2026-12-25)

The 5-distinct-wallets condition gates only creating the MAINNET app
wallet. On testnet, automatic refunds need only the TESTNET app
wallet's private seed on the server:

1. Pi Browser -> Develop (Pi Developer Portal) -> the MRI **testnet**
   app -> App Wallet / wallet configuration. Reveal/copy the private
   seed (starts with `S`, 56 characters) of the connected testnet app
   wallet. It must be the same wallet Pi returns as the payment's
   from-address, and it needs a test-Pi balance for refunds + fees.
2. Vercel -> MRI project -> Settings -> Environment Variables ->
   `PI_WALLET_PRIVATE_SEED` = that seed, Production environment.
   Never send the seed in chat or commit it; never use a
   `NEXT_PUBLIC_` name for it.
3. Redeploy, then check `/api/health`:
   `piNetwork.autoA2UConfigured: true` and `walletSeed: configured`
   (status only, the seed itself is never exposed).

With that set, rejection/cancellation refunds submit and complete
on-chain automatically on testnet with no owner approval. A real Pi
payment is never fake-completed with a SIM txid: simulation happens
only in local development with no Pi API key configured. When the
mainnet wallet exists later, replace the seed with the mainnet app
wallet's seed in the same variable.
