import { describe, expect, it } from 'vitest'
import { absolutePublicProfileUrl, publicProfilePath } from './public-link'

describe('publicProfilePath', () => {
  it('builds doctor and facility public paths', () => {
    expect(publicProfilePath('DOCTOR', 'abc-123')).toBe('/doctors/abc-123')
    expect(publicProfilePath('FACILITY', 'xyz-789')).toBe('/facilities/xyz-789')
  })

  it('returns null for patients, guests and missing ids', () => {
    expect(publicProfilePath('CLIENT', 'abc')).toBeNull()
    expect(publicProfilePath('OWNER', 'abc')).toBeNull()
    expect(publicProfilePath(undefined, 'abc')).toBeNull()
    expect(publicProfilePath('DOCTOR', '')).toBeNull()
    expect(publicProfilePath('DOCTOR', null)).toBeNull()
    expect(publicProfilePath('FACILITY', undefined)).toBeNull()
  })

  it('encodes the id', () => {
    expect(publicProfilePath('DOCTOR', 'a/b')).toBe('/doctors/a%2Fb')
  })
})

describe('absolutePublicProfileUrl', () => {
  it('joins origin and path without double slashes', () => {
    expect(absolutePublicProfileUrl('https://example.com/', 'DOCTOR', 'id1')).toBe(
      'https://example.com/doctors/id1',
    )
    expect(absolutePublicProfileUrl('https://example.com', 'FACILITY', 'id2')).toBe(
      'https://example.com/facilities/id2',
    )
  })

  it('falls back to the path when origin is missing', () => {
    expect(absolutePublicProfileUrl('', 'DOCTOR', 'id1')).toBe('/doctors/id1')
    expect(absolutePublicProfileUrl(null, 'CLIENT', 'id1')).toBeNull()
  })
})
