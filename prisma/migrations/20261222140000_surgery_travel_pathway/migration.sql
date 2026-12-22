-- Safe additive migration:
-- Add surgery / medical travel classification and travel readiness workflow on appointments

DO $$ BEGIN
  CREATE TYPE "AppointmentPurpose" AS ENUM ('CONSULTATION', 'SURGERY', 'FOLLOW_UP', 'DIAGNOSTIC');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "TravelReadinessStatus" AS ENUM ('NOT_REQUIRED', 'PENDING_PREP', 'READY_TO_TRAVEL', 'CONFIRMED_TRAVEL', 'ARRIVED');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE "appointments"
  ADD COLUMN IF NOT EXISTS "purpose" "AppointmentPurpose" NOT NULL DEFAULT 'CONSULTATION',
  ADD COLUMN IF NOT EXISTS "procedureName" TEXT,
  ADD COLUMN IF NOT EXISTS "surgeryCountry" TEXT,
  ADD COLUMN IF NOT EXISTS "surgeryCity" TEXT,
  ADD COLUMN IF NOT EXISTS "hospitalDepartment" TEXT,
  ADD COLUMN IF NOT EXISTS "preOpRequirements" TEXT,
  ADD COLUMN IF NOT EXISTS "estimatedStayDays" INTEGER,
  ADD COLUMN IF NOT EXISTS "travelStatus" "TravelReadinessStatus" NOT NULL DEFAULT 'NOT_REQUIRED',
  ADD COLUMN IF NOT EXISTS "travelArrivalDate" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "travelConfirmedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "travelNotes" TEXT;

CREATE INDEX IF NOT EXISTS "appointments_purpose_idx" ON "appointments"("purpose");
CREATE INDEX IF NOT EXISTS "appointments_travelStatus_idx" ON "appointments"("travelStatus");
