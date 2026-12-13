import { createHash, timingSafeEqual } from 'crypto'

/** Constant-time string comparison via SHA-256 digests (avoids length leakage). */
export function safeSecretEquals(
  provided: string | null | undefined,
  expected: string,
): boolean {
  if (!provided || !expected) return false
  const a = createHash('sha256').update(provided, 'utf8').digest()
  const b = createHash('sha256').update(expected, 'utf8').digest()
  return timingSafeEqual(a, b)
}
