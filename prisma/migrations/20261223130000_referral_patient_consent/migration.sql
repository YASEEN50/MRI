-- Patient consent gate for referrals (decision 2026-12-23):
-- a referral is not activated for the receiver and its summary is not
-- shown to the patient until the patient explicitly approves it in-app.
-- Existing referrals start as PENDING consent; the patient approves or
-- rejects from the case file. No consent is fabricated for past referrals.
CREATE TYPE "ReferralConsentStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

ALTER TABLE "referrals"
  ADD COLUMN "patientConsentStatus" "ReferralConsentStatus" NOT NULL DEFAULT 'PENDING',
  ADD COLUMN "patientConsentAt" TIMESTAMP(3);
