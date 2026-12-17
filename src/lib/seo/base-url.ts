// src/lib/seo/base-url.ts
export function resolveAppBaseUrl(): string {
  const candidates = [
    process.env.NEXT_PUBLIC_APP_URL,
    process.env.NEXTAUTH_URL,
    process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : undefined,
  ]

  for (const raw of candidates) {
    const trimmed = raw?.trim()
    if (!trimmed) continue
    const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`
    try {
      const parsed = new URL(withProtocol)
      return parsed.origin
    } catch {
      continue
    }
  }

  return 'http://localhost:3000'
}
