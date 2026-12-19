import { describe, expect, it } from 'vitest'
import { normalizePushUrl, urlBase64ToUint8Array } from './web-push-client'

describe('normalizePushUrl', () => {
  it('accepts valid same-origin relative paths and query strings', () => {
    expect(normalizePushUrl('/admin/doctors/doc-1/verify')).toBe('/admin/doctors/doc-1/verify')
    expect(normalizePushUrl('/dashboard/client/medical-records?rx=abc')).toBe(
      '/dashboard/client/medical-records?rx=abc',
    )
    expect(normalizePushUrl('  /notifications  ')).toBe('/notifications')
  })

  it('rejects external, protocol-relative, and empty URLs', () => {
    expect(normalizePushUrl(null)).toBe('/notifications')
    expect(normalizePushUrl('')).toBe('/notifications')
    expect(normalizePushUrl('   ')).toBe('/notifications')
    expect(normalizePushUrl('//evil.example/phish')).toBe('/notifications')
    expect(normalizePushUrl('https://evil.example/phish')).toBe('/notifications')
    expect(normalizePushUrl('javascript:alert(1)')).toBe('/notifications')
  })
})

describe('urlBase64ToUint8Array', () => {
  it('decodes base64url strings without padding into raw bytes', () => {
    const sample = Buffer.from([0x04, 0xfb, 0xff, 0x00, 0x41, 0x42])
    const base64url = sample
      .toString('base64')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/g, '')

    const decoded = urlBase64ToUint8Array(base64url)
    expect(decoded).toBeInstanceOf(Uint8Array)
    expect(Array.from(decoded)).toEqual([0x04, 0xfb, 0xff, 0x00, 0x41, 0x42])
  })

  it('trims surrounding whitespace', () => {
    const decoded = urlBase64ToUint8Array('  AQID  ')
    expect(Array.from(decoded)).toEqual([1, 2, 3])
  })
})
