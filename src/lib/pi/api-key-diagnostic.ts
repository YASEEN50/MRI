// Which Pi app does the effective server API key belong to?
// The key itself is app-bound (testnet app vs mainnet app), so the
// incomplete A2U payments it can see reveal its network and app wallet.
// Only public fields are exposed — never the key or seed.

export type ApiKeyAppDiagnostic = {
  status: 'ok' | 'missing_key' | 'unauthorized' | 'unavailable' | 'no_incomplete_payments'
  network: string | null
  appWalletAddress: string | null
  incompleteCount: number | null
}

export function parseIncompletePayments(data: unknown): ApiKeyAppDiagnostic {
  const list = (data as { incomplete_server_payments?: unknown })?.incomplete_server_payments
  if (!Array.isArray(list)) {
    return { status: 'unavailable', network: null, appWalletAddress: null, incompleteCount: null }
  }
  if (list.length === 0) {
    return { status: 'no_incomplete_payments', network: null, appWalletAddress: null, incompleteCount: 0 }
  }
  const first = list[0] as Record<string, unknown>
  return {
    status: 'ok',
    network: typeof first.network === 'string' ? first.network : null,
    appWalletAddress: typeof first.from_address === 'string' ? first.from_address : null,
    incompleteCount: list.length,
  }
}

export async function diagnoseApiKeyApp(apiKey: string | undefined): Promise<ApiKeyAppDiagnostic> {
  if (!apiKey) {
    return { status: 'missing_key', network: null, appWalletAddress: null, incompleteCount: null }
  }
  try {
    const res = await fetch('https://api.minepi.com/v2/payments/incomplete_server_payments', {
      headers: { Authorization: `Key ${apiKey}` },
      signal: AbortSignal.timeout(5000),
      cache: 'no-store',
    })
    if (res.status === 401 || res.status === 403) {
      return { status: 'unauthorized', network: null, appWalletAddress: null, incompleteCount: null }
    }
    if (!res.ok) {
      return { status: 'unavailable', network: null, appWalletAddress: null, incompleteCount: null }
    }
    return parseIncompletePayments(await res.json())
  } catch {
    return { status: 'unavailable', network: null, appWalletAddress: null, incompleteCount: null }
  }
}
