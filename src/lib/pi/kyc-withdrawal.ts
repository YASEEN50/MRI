/**
 * Pi's Platform API exposes no KYC status: UserDTO is uid, username and
 * granted scopes only, and there is no documented /v2/users/{uid}
 * endpoint. The previous check invented that endpoint and rejected
 * every doctor. Withdrawal protection now lives in
 * requestDoctorWithdrawal: Pi-authenticated piUid bound to the account,
 * platform-approved professional verification, atomic balance lock and
 * one open request. Pi itself enforces KYC for mainnet wallets.
 * Kept as a no-op for import compatibility.
 */
export async function requirePiKycForWithdrawal(
  _piUid: string,
): Promise<{ ok: true }> {
  return { ok: true }
}
