// Server-side Pi access token validation — GET /v2/me (Bearer token, no API key)

export interface PiMeResponse {
  uid: string
  username: string
  /**
   * Present only when the user granted the wallet_address scope.
   * Pi needs that grant to resolve the recipient public key for A2U;
   * without it A2U creation fails with 401 missing_scope.
   */
  walletAddress?: string
}

/** Pi/Stellar public key: G + 55 base32 chars. */
const PI_WALLET_ADDRESS_RE = /^G[A-Z2-7]{55}$/

export function parsePiWalletAddress(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined
  const value = raw.trim()
  return PI_WALLET_ADDRESS_RE.test(value) ? value : undefined
}

/**
 * Extract the verified identity from a /v2/me payload. The wallet address
 * is read only from Pi's server response — never from browser input.
 */
export function parsePiMeResponse(data: unknown): PiMeResponse | null {
  if (!data || typeof data !== 'object') return null
  const record = data as Record<string, unknown>
  if (!record.uid || !record.username) return null

  const credentials =
    record.credentials && typeof record.credentials === 'object'
      ? (record.credentials as Record<string, unknown>)
      : undefined
  const walletAddress =
    parsePiWalletAddress(record.wallet_address) ??
    parsePiWalletAddress(credentials?.wallet_address)

  return {
    uid: String(record.uid),
    username: String(record.username),
    ...(walletAddress ? { walletAddress } : {}),
  }
}

export async function verifyPiAccessToken(
  accessToken: string,
): Promise<PiMeResponse | null> {
  if (!accessToken?.trim()) return null

  try {
    const res = await fetch('https://api.minepi.com/v2/me', {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      cache: 'no-store',
    })

    if (!res.ok) {
      console.error('[Pi Auth] /v2/me failed:', res.status)
      return null
    }

    return parsePiMeResponse(await res.json())
  } catch (err) {
    console.error('[Pi Auth] verifyPiAccessToken error:', err)
    return null
  }
}
