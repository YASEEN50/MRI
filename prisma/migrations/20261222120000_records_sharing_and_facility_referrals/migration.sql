-- Safe additive migration:
-- 1) Allow multiple medical records per appointment (drop unique constraint, keep index)
-- 2) Allow referrals to target verified facilities (hospitals, centers, labs)

DROP INDEX IF EXISTS "medical_records_appointmentId_key";
CREATE INDEX IF NOT EXISTS "medical_records_appointmentId_idx" ON "medical_records"("appointmentId");

DO $$ BEGIN
  CREATE TYPE "ReferralTargetType" AS ENUM ('DOCTOR', 'FACILITY');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE "referrals"
  ALTER COLUMN "toDoctorId" DROP NOT NULL;

ALTER TABLE "referrals"
  ADD COLUMN IF NOT EXISTS "targetType" "ReferralTargetType" NOT NULL DEFAULT 'DOCTOR',
  ADD COLUMN IF NOT EXISTS "toFacilityId" TEXT;

CREATE INDEX IF NOT EXISTS "referrals_toFacilityId_idx" ON "referrals"("toFacilityId");

DO $$ BEGIN
  ALTER TABLE "referrals"
    ADD CONSTRAINT "referrals_toFacilityId_fkey"
    FOREIGN KEY ("toFacilityId") REFERENCES "facility_profiles"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;
