-- Safe additive migration for multi-placement ads, short video/image uploads, weighted visibility, and top rotating banner

ALTER TYPE "PaidAdPlacement" ADD VALUE IF NOT EXISTS 'TOP_BANNER';
ALTER TYPE "PaidAdPlacement" ADD VALUE IF NOT EXISTS 'EXPLORE_FEED';

DO $$ BEGIN
  CREATE TYPE "AdMediaType" AS ENUM ('NONE', 'IMAGE', 'VIDEO');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "AdBoostTier" AS ENUM ('STANDARD', 'BOOSTED', 'PREMIUM');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE "paid_advertisements"
  ADD COLUMN IF NOT EXISTS "mediaType" "AdMediaType" NOT NULL DEFAULT 'NONE',
  ADD COLUMN IF NOT EXISTS "videoUrl" TEXT,
  ADD COLUMN IF NOT EXISTS "mediaKey" TEXT,
  ADD COLUMN IF NOT EXISTS "posterUrl" TEXT,
  ADD COLUMN IF NOT EXISTS "bannerTheme" TEXT NOT NULL DEFAULT 'amber',
  ADD COLUMN IF NOT EXISTS "boostTier" "AdBoostTier" NOT NULL DEFAULT 'STANDARD',
  ADD COLUMN IF NOT EXISTS "priorityWeight" INTEGER NOT NULL DEFAULT 100,
  ADD COLUMN IF NOT EXISTS "impressionCount" INTEGER NOT NULL DEFAULT 0;

UPDATE "paid_advertisements"
SET "mediaType" = 'IMAGE'
WHERE "mediaType" = 'NONE' AND "imageUrl" IS NOT NULL AND length(trim("imageUrl")) > 0;

ALTER TABLE "ad_settings"
  ADD COLUMN IF NOT EXISTS "topBannerMultiplier" DECIMAL(5,2) NOT NULL DEFAULT 1.60,
  ADD COLUMN IF NOT EXISTS "exploreFeedMultiplier" DECIMAL(5,2) NOT NULL DEFAULT 1.25,
  ADD COLUMN IF NOT EXISTS "boostMultiplier" DECIMAL(5,2) NOT NULL DEFAULT 1.50,
  ADD COLUMN IF NOT EXISTS "premiumBoostMultiplier" DECIMAL(5,2) NOT NULL DEFAULT 2.20,
  ADD COLUMN IF NOT EXISTS "topBannerRotationSec" INTEGER NOT NULL DEFAULT 7,
  ADD COLUMN IF NOT EXISTS "dailyEstimatedImpressions" INTEGER NOT NULL DEFAULT 300;
