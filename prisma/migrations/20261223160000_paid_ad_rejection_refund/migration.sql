-- Paid-ad rejection refund (owner decision 2026-12-23: when an ad is
-- rejected in review, the money returns in full to its owner, with no
-- platform fee deducted). The ad is paid before review, so rejection
-- must refund automatically via Pi A2U to the advertiser wallet,
-- falling back to credit balance. refundStatus is the idempotency
-- guard: NONE -> PENDING is claimed atomically with the rejection,
-- FAILED is a visible retryable state, COMPLETED never refunds again.
CREATE TYPE "PaidAdRefundStatus" AS ENUM ('NONE', 'PENDING', 'COMPLETED', 'FAILED');

ALTER TABLE "paid_advertisements"
  ADD COLUMN "refundStatus" "PaidAdRefundStatus" NOT NULL DEFAULT 'NONE',
  ADD COLUMN "refundAmount" DECIMAL(10,4),
  ADD COLUMN "refundedAt" TIMESTAMP(3),
  ADD COLUMN "refundTransactionId" TEXT,
  ADD COLUMN "refundFailureReason" TEXT,
  ADD COLUMN "refundAttempts" INTEGER NOT NULL DEFAULT 0;
