# Paid referral (إحالة مدفوعة) — settlement by agreement, and patient refund

Owner decisions, 2026-12-23:

1. A referral can be marked **paid**: covered by what the patient already
   paid for the original appointment. The patient is not charged again
   for the new doctor/facility.
2. Activation requires **both** consents: the receiving doctor/facility
   accepts on these terms (`receiverConsentStatus`) and the patient
   approves (`patientConsentStatus`), in either order. Rejection by
   either side cancels the referral; there is no renegotiation state —
   the referring doctor may create a new referral with a new amount.
3. **Settlement between the two doctors is by their agreement**
   («حسب اتفاقهم»), not a platform percentage.
4. **The doctor may return the amount to the patient**, in full or in
   part, with a clear reason the patient sees.
5. **No platform fee is deducted from a refunded amount**
   («في حال اعيد المبلغ للمريض ليس هناك خصم رسوم للمنصه»): the patient
   receives the full refunded amount and the platform's 5% fee on the
   refunded portion is reversed in full, so the platform earns nothing
   from a cancelled/refunded payment.

## Settlement by agreement

- At creation of a paid referral **to a doctor**, the referring doctor
  proposes `settlementAmount`. It is required, must be > 0, and may not
  exceed the referring doctor's share of the original payment (95%
  after the 5% platform fee, `coveredFeeAmount` snapshot), nor the
  referring doctor's current `piBalance`.
- The receiving doctor sees the amount explicitly in the consent
  request (list badge and notification) before accepting; accepting is
  agreement to that amount. Rejecting cancels the referral.
- On activation (both consents), in one transaction: the amount moves
  from the referring doctor's `piBalance` to the receiver's, a ledger
  pair of `REFERRAL_SETTLEMENT` transaction rows is written (debit for
  the sender, credit for the receiver, `amountTotal` 0 because this is
  an internal transfer of already-paid money, no new platform fee), and
  both doctors are notified. `settlementSettledAt` plus the
  balance-guarded debit make settlement idempotent — a retry or a
  concurrent second consent cannot settle twice.
- If the referring doctor's balance no longer covers the agreed amount
  at activation, nothing is recorded and the referral is not activated.
- Paid referrals **to a facility** carry no settlement amount:
  facilities have no `piBalance`, so settlement is doctor-to-doctor
  only. The coverage and both-consents rules still apply.

## Unpaid transfer (تحويل غير مدفوع)

The referring doctor may instead choose an unpaid transfer: the patient
pays the receiving doctor's own consultation fee, snapshotted at
creation (`patientFeeAmount`) and shown to the patient before consent.
Nothing is charged at consent or activation; the patient pays through
the normal booking Pi flow. Both consents are required, as above. An
unpaid transfer to a facility, or to a doctor with no consultation fee
set, is rejected at creation rather than inventing a price.

## Doctor refund to the patient

`POST /api/appointments/[id]/refund` (owning doctor only, reason
required, amount optional = full remaining) extends the existing
cancellation refund in `src/lib/payment/appointment-refund.ts`; same
payout route (Pi A2U to the patient wallet, falling back to patient
credit balance). The patient is notified with the reason.

Accounting, proportional to the refunded fraction of what was paid:

- The patient receives the **full** refunded amount; no platform fee is
  deducted from it.
- The platform returns its 5% fee share of the refunded portion (the
  refund row carries a negative `platformFee`, so aggregates net to
  zero fee on refunded money).
- The doctor's 95% share of the refunded portion is clawed back from
  `piBalance`. A doctor-initiated refund must be coverable from the
  doctor's balance (plus any settlement reversal coming back), so the
  platform never funds a doctor's goodwill refund.
- Paid-referral settlement interaction: an already-settled amount is
  reversed proportionally (receiver -> referring doctor, ledger pair,
  tracked in `settlementReversedAmount` so it is never reversed twice;
  capped at the receiver's available balance), and an unsettled agreed
  amount is reduced proportionally, so no settlement is paid from money
  returned to the patient. A full refund cancels a still-pending paid
  referral and zeroes its unsettled amount.
- Double refunds are prevented by summing prior REFUND rows under an
  appointment row lock before claiming the new refund; a refund may
  never exceed the remaining paid amount. Partial refunds keep the
  appointment paid; a cumulative full refund clears `isPaid`.

## Migrations — must be applied before/with deployment

`20261223130000_referral_patient_consent`,
`20261223140000_paid_referral`, and
`20261223150000_paid_referral_settlement` (settlement amount/settled-at/
reversed-amount columns and the `REFERRAL_SETTLEMENT` transaction type)
must be applied to production (`prisma migrate deploy` or
`vercel-build:migrate`) before or with deploying this code, otherwise
referral and case-file queries fail on the missing columns. They have
**not** been applied to production by this change.
