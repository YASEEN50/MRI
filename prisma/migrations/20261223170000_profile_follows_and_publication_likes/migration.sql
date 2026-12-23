-- Profile follows (doctor + facility), follow-notification preferences,
-- and publication likes (owner decision 2026-12-23: best practical
-- implementation, not a minimal one). Additive only: three new tables
-- and one new enum; no existing table or data is altered.
-- profile_follows carries a CHECK constraint so exactly one target is
-- set and it matches targetType; unique pairs prevent duplicate follows
-- and duplicate likes at the database level.

CREATE TYPE "FollowTargetType" AS ENUM ('DOCTOR', 'FACILITY');

CREATE TABLE "profile_follows" (
    "id" TEXT NOT NULL,
    "followerId" TEXT NOT NULL,
    "targetType" "FollowTargetType" NOT NULL,
    "doctorId" TEXT,
    "facilityId" TEXT,
    "notificationsMuted" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "profile_follows_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "profile_follows_target_check" CHECK (
        ("targetType" = 'DOCTOR' AND "doctorId" IS NOT NULL AND "facilityId" IS NULL)
        OR ("targetType" = 'FACILITY' AND "facilityId" IS NOT NULL AND "doctorId" IS NULL)
    )
);

CREATE TABLE "follow_notification_settings" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "mutedAll" BOOLEAN NOT NULL DEFAULT false,
    "notifyPublications" BOOLEAN NOT NULL DEFAULT true,
    "notifyAvailability" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "follow_notification_settings_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "publication_likes" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "publicationId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "publication_likes_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "profile_follows_followerId_doctorId_key" ON "profile_follows"("followerId", "doctorId");
CREATE UNIQUE INDEX "profile_follows_followerId_facilityId_key" ON "profile_follows"("followerId", "facilityId");
CREATE INDEX "profile_follows_followerId_createdAt_idx" ON "profile_follows"("followerId", "createdAt" DESC);
CREATE INDEX "profile_follows_doctorId_createdAt_idx" ON "profile_follows"("doctorId", "createdAt" DESC);
CREATE INDEX "profile_follows_facilityId_createdAt_idx" ON "profile_follows"("facilityId", "createdAt" DESC);

CREATE UNIQUE INDEX "follow_notification_settings_userId_key" ON "follow_notification_settings"("userId");

CREATE UNIQUE INDEX "publication_likes_userId_publicationId_key" ON "publication_likes"("userId", "publicationId");
CREATE INDEX "publication_likes_publicationId_createdAt_idx" ON "publication_likes"("publicationId", "createdAt" DESC);
CREATE INDEX "publication_likes_userId_createdAt_idx" ON "publication_likes"("userId", "createdAt" DESC);

ALTER TABLE "profile_follows" ADD CONSTRAINT "profile_follows_followerId_fkey"
    FOREIGN KEY ("followerId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "profile_follows" ADD CONSTRAINT "profile_follows_doctorId_fkey"
    FOREIGN KEY ("doctorId") REFERENCES "doctor_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "profile_follows" ADD CONSTRAINT "profile_follows_facilityId_fkey"
    FOREIGN KEY ("facilityId") REFERENCES "facility_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "follow_notification_settings" ADD CONSTRAINT "follow_notification_settings_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "publication_likes" ADD CONSTRAINT "publication_likes_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "publication_likes" ADD CONSTRAINT "publication_likes_publicationId_fkey"
    FOREIGN KEY ("publicationId") REFERENCES "publications"("id") ON DELETE CASCADE ON UPDATE CASCADE;
