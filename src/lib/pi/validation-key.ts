/**
 * Pi Developer Portal domain-validation key, served at /validation-key.txt.
 *
 * One Vercel deployment currently answers on two domains: the main domain
 * (mri-yaseen2.vercel.app) is registered as the Mainnet app, and the alias
 * mri-testnet.vercel.app as the Testnet app. Each domain must present only
 * its own app's key, so the route picks the key by request Host:
 * the Testnet alias always serves the Testnet key, every other host serves
 * PI_VALIDATION_KEY (the Mainnet key set in Vercel).
 *
 * The keys are public by design (Pi fetches them from the open URL), not
 * secrets. Until PI_VALIDATION_KEY is set, other hosts fall back to the
 * Testnet key so the previously verified domain keeps working unchanged.
 */
export const DEFAULT_PI_VALIDATION_KEY =
  '040e340d8b179c8e3e1e851bb6ce10552f708733bfb6e16b00f3b7bd2a8ca6e4657930eaa4e0df58b4dac59970f9a48d46d0dd603e4d6a76d87cb887b598f0d2'

export const PI_TESTNET_VALIDATION_HOST = 'mri-testnet.vercel.app'

export function getPiValidationKey(
  env: Record<string, string | undefined> = process.env,
): string {
  return env.PI_VALIDATION_KEY?.trim() || DEFAULT_PI_VALIDATION_KEY
}

export function getPiValidationKeyForHost(
  host: string | null | undefined,
  env: Record<string, string | undefined> = process.env,
): string {
  const normalizedHost = host?.trim().toLowerCase().split(':')[0]
  if (normalizedHost === PI_TESTNET_VALIDATION_HOST) {
    return DEFAULT_PI_VALIDATION_KEY
  }
  return getPiValidationKey(env)
}
