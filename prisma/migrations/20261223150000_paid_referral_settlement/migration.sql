-- Paid referral settlement by agreement between the two doctors
-- (owner decision 2026-12-23: "حسب اتفاقهم"). The referring doctor
-- proposes settlementAmount at creation, the receiving doctor sees it
-- before consenting, and on activation (both consents) the amount moves
-- once from the referring doctor's piBalance to the receiver's.
-- settlementSettledAt is the idempotency guard against double settlement.
-- No platform percentage is taken and the patient is not charged again.
ALTER TYPE "TransactionType" ADD VALUE 'REFERRAL_SETTLEMENT';

ALTER TABLE "referrals"
  ADD COLUMN "settlementAmount" DECIMAL(10,4),
  ADD COLUMN "settlementSettledAt" TIMESTAMP(3);

-- Doctor-initiated patient refund interaction: track how much of a settled
-- referral amount has been reversed back proportionally to refunds.
ALTER TABLE "referrals"
  ADD COLUMN "settlementReversedAmount" DECIMAL(10,4) NOT NULL DEFAULT 0;
