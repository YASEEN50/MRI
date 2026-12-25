import { createPrivateKey, createPublicKey } from 'node:crypto'
import { isValidPiWalletSeed } from './a2u-mode'

// Stellar/Pi StrKey: base32(version byte || 32-byte payload || CRC16-XModem).
const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
const SECRET_SEED_VERSION = 18 << 3 // 'S...'
const ACCOUNT_ID_VERSION = 6 << 3 // 'G...'

function crc16Xmodem(bytes: Buffer): number {
  let crc = 0
  for (const byte of bytes) {
    crc ^= byte << 8
    for (let i = 0; i < 8; i++) {
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff
    }
  }
  return crc
}

function base32Decode(text: string): Buffer | null {
  let bits = 0
  let value = 0
  const out: number[] = []
  for (const ch of text) {
    const idx = BASE32.indexOf(ch)
    if (idx < 0) return null
    value = (value << 5) | idx
    bits += 5
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff)
      bits -= 8
    }
  }
  return Buffer.from(out)
}

function base32Encode(bytes: Buffer): string {
  let bits = 0
  let value = 0
  let out = ''
  for (const byte of bytes) {
    value = (value << 8) | byte
    bits += 8
    while (bits >= 5) {
      out += BASE32[(value >>> (bits - 5)) & 31]
      bits -= 5
    }
  }
  if (bits > 0) out += BASE32[(value << (5 - bits)) & 31]
  return out
}

function strKeyEncode(version: number, payload: Buffer): string {
  const body = Buffer.concat([Buffer.from([version]), payload])
  const crc = crc16Xmodem(body)
  return base32Encode(
    Buffer.concat([body, Buffer.from([crc & 0xff, (crc >>> 8) & 0xff])]),
  )
}

/**
 * Derive ONLY the public G-address of the app wallet from its S-seed.
 *
 * Lets the owner identify which of his seeds is the MRI app-wallet seed
 * without ever sending a seed anywhere: he sets one candidate seed as
 * PI_WALLET_PRIVATE_SEED in Vercel, redeploys, opens /api/health and
 * compares appWalletAddress with the app wallet address shown in Pi
 * Developer Portal. The seed itself is never returned, logged or stored
 * here; a missing, malformed or checksum-bad seed yields null.
 */
export function deriveAppWalletAddress(
  seed: string | undefined,
): string | null {
  if (!seed || !isValidPiWalletSeed(seed)) return null
  try {
    const decoded = base32Decode(seed)
    if (!decoded || decoded.length !== 35) return null
    if (decoded[0] !== SECRET_SEED_VERSION) return null
    const body = decoded.subarray(0, 33)
    const expected = crc16Xmodem(body)
    if (decoded[33] !== (expected & 0xff)) return null
    if (decoded[34] !== ((expected >>> 8) & 0xff)) return null

    // Ed25519: wrap the 32-byte raw seed in a PKCS8 DER envelope, then
    // read the raw public key out of the SPKI DER export.
    const pkcs8 = Buffer.concat([
      Buffer.from('302e020100300506032b657004220420', 'hex'),
      decoded.subarray(1, 33),
    ])
    const privateKey = createPrivateKey({
      key: pkcs8,
      format: 'der',
      type: 'pkcs8',
    })
    const spki = createPublicKey(privateKey).export({
      format: 'der',
      type: 'spki',
    }) as Buffer
    const publicKey = spki.subarray(spki.length - 32)
    return strKeyEncode(ACCOUNT_ID_VERSION, publicKey)
  } catch {
    return null
  }
}
