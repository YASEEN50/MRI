/**
 * Pi Developer Portal domain-validation key, served at /validation-key.txt.
 *
 * Each deployment (Testnet / Mainnet) must present only its own app's key,
 * so the value comes from the PI_VALIDATION_KEY env var of that deployment.
 * The key is public by design (Pi fetches it from the open URL), not a secret.
 *
 * Until PI_VALIDATION_KEY is set in Vercel, fall back to the current Testnet
 * key so the existing verified domain keeps working unchanged.
 */
export const DEFAULT_PI_VALIDATION_KEY =
  '040e340d8b179c8e3e1e851bb6ce10552f708733bfb6e16b00f3b7bd2a8ca6e4657930eaa4e0df58b4dac59970f9a48d46d0dd603e4d6a76d87cb887b598f0d2'

export function getPiValidationKey(
  env: Record<string, string | undefined> = process.env,
): string {
  return env.PI_VALIDATION_KEY?.trim() || DEFAULT_PI_VALIDATION_KEY
}
