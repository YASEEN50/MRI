ALTER TABLE "transactions" ADD COLUMN "piPaymentId" TEXT;

-- Backfill from JSON notes, keeping only the earliest row per payment id so
-- pre-existing duplicates cannot break the unique index.
UPDATE "transactions" t
SET "piPaymentId" = sub.pid
FROM (
  SELECT id, pid FROM (
    SELECT id,
           CASE WHEN notes ~ '^\s*\{' THEN (notes::jsonb ->> 'piPaymentId') END AS pid,
           ROW_NUMBER() OVER (
             PARTITION BY CASE WHEN notes ~ '^\s*\{' THEN (notes::jsonb ->> 'piPaymentId') END
             ORDER BY "createdAt" ASC
           ) AS rn
    FROM "transactions"
  ) ranked
  WHERE pid IS NOT NULL AND pid <> '' AND rn = 1
) sub
WHERE t.id = sub.id;

CREATE UNIQUE INDEX "transactions_piPaymentId_key" ON "transactions"("piPaymentId");
