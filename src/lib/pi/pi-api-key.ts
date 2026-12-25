/** Server-side Pi Platform API key (approve/complete/KYC). Accepts either env name. */
export function getPiNetworkApiKey(): string | undefined {
  const key = process.env.PI_NETWORK_API_KEY || process.env.PI_API_KEY
  return key?.trim() || undefined
}

/** Which env var supplies the effective key (name only, never the value).
 * PI_NETWORK_API_KEY wins over PI_API_KEY, so a stale mainnet key left in
 * the first silently overrides a testnet key in the second. */
export function getPiApiKeySource(): 'PI_NETWORK_API_KEY' | 'PI_API_KEY' | null {
  if (process.env.PI_NETWORK_API_KEY?.trim()) return 'PI_NETWORK_API_KEY'
  if (process.env.PI_API_KEY?.trim()) return 'PI_API_KEY'
  return null
}

export function isPiPaymentsConfigured(): boolean {
  return !!getPiNetworkApiKey()
}

export function isPiSandboxMode(): boolean {
  return process.env.PI_SANDBOX === 'true' || process.env.NEXT_PUBLIC_PI_SANDBOX === 'true'
}

export const PI_PAYMENTS_NOT_CONFIGURED_MSG =
  'مفتاح Pi غير مُعدّ على الخادم. أضف PI_API_KEY أو PI_NETWORK_API_KEY في Vercel.'

export function requirePiNetworkApiKey(): string {
  const key = getPiNetworkApiKey()
  if (!key) {
    throw new Error(PI_PAYMENTS_NOT_CONFIGURED_MSG)
  }
  return key
}
