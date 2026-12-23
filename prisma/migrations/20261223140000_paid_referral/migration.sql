-- Referral types (decisions 2026-12-23): paid = covered by what the patient
-- already paid for the original appointment, no extra patient charge.
-- Activation requires BOTH patient consent and receiver consent.
-- No money moves in this migration and no receiver share percentage is
-- invented: the share rule still needs the owner's decision, because the
-- original payment was already split 5% platform / 95% original doctor
-- and settled at payment time (see docs/PAID_REFERRAL.md).
ALTER TABLE "referrals"
  ADD COLUMN "isPaidReferral" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "coveredFeeAmount" DECIMAL(10,4),
  ADD COLUMN "patientFeeAmount" DECIMAL(10,4),
  ADD COLUMN "receiverConsentStatus" "ReferralConsentStatus" NOT NULL DEFAULT 'PENDING',
  ADD COLUMN "receiverConsentAt" TIMESTAMP(3);
