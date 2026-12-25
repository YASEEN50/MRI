/**
 * wallet_address is required for A2U: Pi resolves the recipient's public
 * key only when the recipient granted this scope, otherwise A2U creation
 * fails with 401 missing_scope. Every authenticate call must request it.
 */
export const PI_AUTH_SCOPES = ['username', 'payments', 'wallet_address'] as const

/** U2A product: Premio premium subscription for doctors */
export const PREMIO_PRODUCT = {
  purpose: 'PREMIO' as const,
  memoPrefix: 'اشتراك بريميو',
}
