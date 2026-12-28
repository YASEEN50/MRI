import { getPiValidationKeyForHost } from '@/lib/pi/validation-key'

// Pi Developer Portal fetches this URL to verify domain ownership.
// The Testnet alias domain serves the Testnet key; the main domain serves
// the Mainnet key from PI_VALIDATION_KEY.
export const dynamic = 'force-dynamic'

export function GET(request: Request) {
  const host = request.headers.get('host') ?? new URL(request.url).host
  return new Response(getPiValidationKeyForHost(host), {
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  })
}
