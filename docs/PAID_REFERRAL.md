# Paid referral (إحالة مدفوعة) — rule and open decision

Decision by the owner, 2026-12-23: a referral can be marked **paid**,
meaning it is covered by what the patient already paid for the original
appointment. The patient is not charged again for the new doctor/facility.
Activation requires **both** consents:

1. The receiving doctor/facility accepts the referral on these terms
   (`receiverConsentStatus`).
2. The patient approves it (`patientConsentStatus`).

States: awaiting receiver consent / awaiting patient consent (either order),
then `ACCEPTED` only when both approved; rejection by either side cancels
the referral. The patient sees the summary in the case file, marked as
covered with no extra charge, without internal notes.

Eligibility: a paid referral requires a paid original appointment between
the patient and the referring doctor (`Appointment.isPaid`). The original
fee is snapshotted in `coveredFeeAmount` for transparency.

## Money: what exists today, and what still needs a decision

Existing payment split (`src/lib/payment/platform-fee.ts`): platform fee
5%, original doctor 95%, settled to the original doctor's `piBalance` at
payment time. There is **no existing split mechanism between two doctors**,
and the original doctor has already been credited before any referral.

Therefore no receiver share is deducted or moved by this feature, and no
percentage is invented. The owner still needs to decide:

- The receiver share percentage, and of what base (original fee, or the
  original doctor's 95%).
- The source of that share: deducted from the referring doctor's balance,
  paid from the platform fee, or held back from future settlements.
- Timing: on activation, or on referral completion.

Until that decision, a paid referral is a consent-and-coverage state only:
the patient pays nothing extra, and settlement between doctors is manual.

## Unpaid transfer (تحويل غير مدفوع)

The referring doctor may instead choose an unpaid transfer: the patient
pays the receiving doctor's own consultation fee. The fee is snapshotted
from the receiving doctor's `consultationFee` at creation
(`patientFeeAmount`) and shown to the patient in the consent request.
Nothing is charged at consent or activation; the patient pays only through
the normal booking Pi payment flow with the new doctor, after seeing the
price and explicitly consenting. Both consents (receiver and patient) are
required before activation, exactly as for a paid referral. An unpaid
transfer to a facility, or to a doctor with no consultation fee set, is
rejected at creation rather than inventing a price.
