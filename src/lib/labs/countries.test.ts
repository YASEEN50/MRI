import { describe, expect, it } from 'vitest'
import { buildLabCountryOptions, getCountryDisplayName } from '@/lib/labs/countries'

describe('lab country catalog helpers', () => {
  it('returns localized country display names', () => {
    expect(getCountryDisplayName('SA', 'en')).toMatch(/Saudi/i)
    expect(getCountryDisplayName('EG', 'en')).toMatch(/Egypt/i)
    expect(getCountryDisplayName('SA', 'ar')).toContain('السعودية')
  })

  it('sorts countries with verified labs before empty fallback countries', () => {
    const options = buildLabCountryOptions('en', [
      { code: 'TR', count: 3 },
      { code: 'eg', count: 2 },
    ])
    expect(options[0].count).toBeGreaterThan(0)
    expect(options[1].count).toBeGreaterThan(0)
    const tr = options.find((o) => o.code === 'TR')
    expect(tr?.count).toBe(3)
  })

  it('includes unknown valid codes from database counts', () => {
    const options = buildLabCountryOptions('en', [{ code: 'AZ', count: 1 }])
    expect(options.find((o) => o.code === 'AZ')?.count).toBe(1)
  })
})
