import { readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const send = vi.hoisted(() => vi.fn())
vi.mock('@aws-sdk/client-s3', () => {
  const command = (type: string) =>
    class {
      constructor(public input: any) {}
      type = type
    }
  return {
    S3Client: class {
      send = send
    },
    PutObjectCommand: command('put'),
    GetObjectCommand: command('get'),
    HeadObjectCommand: command('head'),
    DeleteObjectCommand: command('delete'),
    ListObjectsV2Command: command('list'),
  }
})
vi.mock('@aws-sdk/s3-request-presigner', () => ({
  getSignedUrl: vi.fn(
    async (_c: unknown, cmd: any, o: any) =>
      `signed:${cmd.input.Bucket}/${cmd.input.Key}?t=${o.expiresIn}`,
  ),
}))

import { uploadFile, getPrivateDownloadUrl } from './r2-client'
import { isSensitiveKey } from './sensitive-keys'

beforeEach(() => {
  send.mockReset().mockResolvedValue({})
  vi.stubEnv('R2_ACCESS_KEY_ID', 'a')
  vi.stubEnv('R2_SECRET_ACCESS_KEY', 'b')
  vi.stubEnv('R2_BUCKET_NAME', 'public')
  vi.stubEnv('R2_PRIVATE_BUCKET_NAME', 'private')
  vi.stubEnv('R2_PUBLIC_URL', 'https://cdn.example')
})
afterEach(() => vi.unstubAllEnvs())

const read = (rel: string) => readFileSync(join(process.cwd(), rel), 'utf8')
const put = (key: string) =>
  uploadFile({ key, body: Buffer.from('x'), contentType: 'image/jpeg' })

describe('private storage', () => {
  it('stores sensitive files privately and links them through the auth route', async () => {
    expect((await put('license/a.jpg')).url).toBe('/api/files/license/a.jpg')
    expect(send.mock.calls[0]![0].input.Bucket).toBe('private')
  })

  it('leaves public media where it was', async () => {
    expect((await put('avatars/a.jpg')).url).toBe(
      'https://cdn.example/avatars/a.jpg',
    )
    expect(send.mock.calls[0]![0].input.Bucket).toBe('public')
    expect(isSensitiveKey('ads/a.jpg')).toBe(false)
  })

  it('signs short links only for objects that are in the private bucket', async () => {
    expect(await getPrivateDownloadUrl('chat/a.pdf', 9999)).toBe(
      'signed:private/chat/a.pdf?t=300',
    )
    send.mockRejectedValueOnce(new Error('NotFound'))
    expect(await getPrivateDownloadUrl('chat/b.pdf')).toBeNull()
    expect(await getPrivateDownloadUrl('avatars/a.jpg')).toBeNull()
  })
})

describe('public surface', () => {
  it('public doctor API omits document links and phone', () => {
    const route = read('src/app/api/doctors/[id]/route.ts')
    const get = route.slice(0, route.indexOf('async function PUT'))
    for (const field of ['licenseImageUrl', 'documentUrl', 'phone:']) {
      expect(get).not.toContain(field)
    }
  })

  it('the old upload-face route is gone', () => {
    expect(
      existsSync(join(process.cwd(), 'src/app/api/doctor/upload-face/route.ts')),
    ).toBe(false)
  })
})
