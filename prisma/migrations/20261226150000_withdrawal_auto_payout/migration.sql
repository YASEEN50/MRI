ALTER TABLE "withdrawal_requests"
  ADD COLUMN "signedXdr" TEXT,
  ADD COLUMN "signedTxHash" TEXT,
  ADD COLUMN "lockedUntil" TIMESTAMP(3),
  ADD COLUMN "nextRetryAt" TIMESTAMP(3),
  ADD COLUMN "attempts" INTEGER NOT NULL DEFAULT 0;
