import { describe, expect, it } from 'vitest'
import { resolvePostLoginPath } from './pi-post-login-path'

describe('resolvePostLoginPath (one-tap signup)', () => {
  it('sends incomplete client/doctor/facility home, never to onboarding', () => {
    for (const role of ['CLIENT', 'DOCTOR', 'FACILITY']) {
      expect(
        resolvePostLoginPath({ user: { role, isProfileComplete: false } }),
      ).toBe('/')
    }
  })

  it('keeps owner and unknown-role destinations', () => {
    expect(resolvePostLoginPath({ user: { role: 'OWNER' } })).toBe('/owner')
    expect(resolvePostLoginPath({ user: { role: undefined } })).toBe('/select-role')
    expect(resolvePostLoginPath(null)).toBe('/pi-app.html')
  })
})
