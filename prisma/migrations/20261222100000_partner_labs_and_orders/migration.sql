-- Safe additive migration for partner labs and cross-border lab orders

DO $$ BEGIN
  CREATE TYPE "LabOrderStatus" AS ENUM (
    'ORDERED',
    'ACCEPTED',
    'IN_PROGRESS',
    'RESULT_UPLOADED',
    'REVIEWED',
    'CANCELLED'
  );
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "LabOrderPriority" AS ENUM (
    'ROUTINE',
    'URGENT',
    'PRE_SURGERY'
  );
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS "lab_partners" (
  "id" TEXT NOT NULL,
  "doctorId" TEXT NOT NULL,
  "labFacilityId" TEXT NOT NULL,
  "notes" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "lab_partners_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "lab_partners_doctorId_labFacilityId_key"
  ON "lab_partners"("doctorId", "labFacilityId");
CREATE INDEX IF NOT EXISTS "lab_partners_doctorId_idx" ON "lab_partners"("doctorId");
CREATE INDEX IF NOT EXISTS "lab_partners_labFacilityId_idx" ON "lab_partners"("labFacilityId");

DO $$ BEGIN
  ALTER TABLE "lab_partners"
    ADD CONSTRAINT "lab_partners_doctorId_fkey"
    FOREIGN KEY ("doctorId") REFERENCES "doctor_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "lab_partners"
    ADD CONSTRAINT "lab_partners_labFacilityId_fkey"
    FOREIGN KEY ("labFacilityId") REFERENCES "facility_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS "lab_orders" (
  "id" TEXT NOT NULL,
  "orderCode" TEXT NOT NULL,
  "doctorId" TEXT NOT NULL,
  "clientId" TEXT NOT NULL,
  "facilityId" TEXT,
  "appointmentId" TEXT,
  "tests" TEXT[] DEFAULT ARRAY[]::TEXT[],
  "clinicalNotes" TEXT,
  "labNotes" TEXT,
  "priority" "LabOrderPriority" NOT NULL DEFAULT 'ROUTINE',
  "status" "LabOrderStatus" NOT NULL DEFAULT 'ORDERED',
  "resultRecordId" TEXT,
  "resultUploadedAt" TIMESTAMP(3),
  "reviewedAt" TIMESTAMP(3),
  "cancelledReason" TEXT,
  "dueDate" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "lab_orders_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "lab_orders_orderCode_key" ON "lab_orders"("orderCode");
CREATE UNIQUE INDEX IF NOT EXISTS "lab_orders_resultRecordId_key" ON "lab_orders"("resultRecordId");
CREATE INDEX IF NOT EXISTS "lab_orders_doctorId_status_idx" ON "lab_orders"("doctorId", "status");
CREATE INDEX IF NOT EXISTS "lab_orders_clientId_createdAt_idx" ON "lab_orders"("clientId", "createdAt" DESC);
CREATE INDEX IF NOT EXISTS "lab_orders_facilityId_status_idx" ON "lab_orders"("facilityId", "status");
CREATE INDEX IF NOT EXISTS "lab_orders_status_idx" ON "lab_orders"("status");

DO $$ BEGIN
  ALTER TABLE "lab_orders"
    ADD CONSTRAINT "lab_orders_doctorId_fkey"
    FOREIGN KEY ("doctorId") REFERENCES "doctor_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "lab_orders"
    ADD CONSTRAINT "lab_orders_clientId_fkey"
    FOREIGN KEY ("clientId") REFERENCES "client_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "lab_orders"
    ADD CONSTRAINT "lab_orders_facilityId_fkey"
    FOREIGN KEY ("facilityId") REFERENCES "facility_profiles"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "lab_orders"
    ADD CONSTRAINT "lab_orders_appointmentId_fkey"
    FOREIGN KEY ("appointmentId") REFERENCES "appointments"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "lab_orders"
    ADD CONSTRAINT "lab_orders_resultRecordId_fkey"
    FOREIGN KEY ("resultRecordId") REFERENCES "medical_records"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;
