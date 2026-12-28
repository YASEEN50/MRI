import { getPiValidationKey } from '@/lib/pi/validation-key'

// Pi Developer Portal fetches this URL to verify domain ownership.
// The key differs per deployment (Testnet / Mainnet) via PI_VALIDATION_KEY.
export const dynamic = 'force-dynamic'

export function GET() {
  return new Response(getPiValidationKey(), {
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  })
}
