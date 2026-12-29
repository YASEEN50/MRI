// Temporary Testnet A2U checklist probe.
//
// Sends one fixed 0.01 Test-Pi payment from the paired Testnet app to the
// signed-in Pioneer, so the Developer Portal five-wallet condition can be
// satisfied on the correct app registration. Hard limits by design:
// - off unless PI_ENABLE_A2U_TEST=true (default closed)
// - only on the Testnet hosts below, never on the Mainnet host
// - once per Pi uid (unique DB row), six successful payments total
//   (the owner's own proof press consumed one slot, and the owner's
//   wallet may not count toward the Portal's five)
// - fixed amount, recipient is the verified access-token owner only
// - never cancels or completes any other pending payment
// Delete this module, its route, page and table once the five are done.

export const A2U_TEST_AMOUNT = 0.01
export const A2U_TEST_MAX_SUCCESSES = 6
export const A2U_TEST_HOSTS = ['mri-testnet.vercel.app', 'mri7661.pinet.com'] as const

export function isA2UTestEnabled(
  env: Record<string, string | undefined> = process.env,
): boolean {
  return env.PI_ENABLE_A2U_TEST === 'true'
}

export function isAllowedA2UTestHost(host: string | null | undefined): boolean {
  if (!host) return false
  const normalized = host.trim().toLowerCase().split(':')[0]
  return (A2U_TEST_HOSTS as readonly string[]).includes(normalized)
}

export type A2UTestClaimStatus = 'PENDING' | 'SUCCEEDED' | 'FAILED'

export type A2UTestDecision =
  | { action: 'allow' }
  | { action: 'already-succeeded' }
  | { action: 'in-progress' }
  | { action: 'limit-reached' }

/**
 * Decide whether this uid may attempt a payment now.
 * activeCount = rows in PENDING or SUCCEEDED (reserved + done slots).
 * A FAILED row may retry, but only while a slot is still free.
 */
export function decideA2UTestClaim(
  existingStatus: A2UTestClaimStatus | null,
  activeCount: number,
): A2UTestDecision {
  if (existingStatus === 'SUCCEEDED') return { action: 'already-succeeded' }
  if (existingStatus === 'PENDING') return { action: 'in-progress' }
  if (activeCount >= A2U_TEST_MAX_SUCCESSES) return { action: 'limit-reached' }
  return { action: 'allow' }
}

/**
 * Pi itself checks the recipient's wallet_address grant when the A2U
 * payment is created by uid; /v2/me does not reliably echo the address,
 * so it must not gate the attempt. This only recognises Pi's refusal so
 * the user gets an actionable message instead of a generic failure.
 */
export function isMissingWalletScopeError(err: unknown): boolean {
  const text =
    err instanceof Error
      ? err.message
      : typeof err === 'string'
        ? err
        : JSON.stringify(err ?? '')
  return /missing_scope|wallet_address/i.test(text)
}
