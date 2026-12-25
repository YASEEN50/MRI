/** pi-backend requires the S-prefixed 56-character seed of the app wallet. */
export function isValidPiWalletSeed(seed: string | undefined): boolean {
  return !!seed && seed.startsWith('S') && seed.length === 56
}

/**
 * How an A2U payout completes. Simulation is only for local development
 * with no Pi API key at all. Whenever a real Pi app key is configured —
 * testnet or mainnet — the payment exists on Pi's servers, so it must
 * either be submitted on-chain automatically with the app-wallet seed or
 * stay explicitly pending; it must never be fake-completed with a SIM
 * txid while no coins move. The 5-distinct-wallets condition gates only
 * creating the MAINNET app wallet; on testnet the testnet app wallet's
 * seed in Vercel is all automatic refunds need.
 */
export function resolveA2UCompletionMode(input: {
  paymentsConfigured: boolean
  walletSeed: string | undefined
}): 'simulate' | 'auto' | 'pending' {
  if (!input.paymentsConfigured) return 'simulate'
  return isValidPiWalletSeed(input.walletSeed) ? 'auto' : 'pending'
}
