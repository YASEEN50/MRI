CREATE TABLE "a2u_test_claims" (
    "id" TEXT NOT NULL,
    "piUid" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "piPaymentId" TEXT,
    "txid" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "a2u_test_claims_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "a2u_test_claims_piUid_key" ON "a2u_test_claims"("piUid");

CREATE INDEX "a2u_test_claims_status_idx" ON "a2u_test_claims"("status");
