import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { formatDoctorWithdrawalName } from '@/lib/payment/doctor-withdrawal'

const read = (rel: string) => readFileSync(join(process.cwd(), rel), 'utf8')

describe('doctor hub organization and polish', () => {
  it('groups doctor tools into 4 clear categories without duplicating bookings', () => {
    const page = read('src/app/dashboard/doctor/page.tsx')
    expect(page).toContain('const HUB_GROUPS: ReadonlyArray<HubGroup>')
    expect(page).toContain("id: 'clinical'")
    expect(page).toContain("id: 'practice'")
    expect(page).toContain("id: 'finance'")
    expect(page).toContain("id: 'account'")
    expect(page).not.toContain("key: 'bookings'")
  })

  it('renders CopyPublicLink only once and links Pi balance card to withdrawals', () => {
    const page = read('src/app/dashboard/doctor/page.tsx')
    const matches = page.match(/<CopyPublicLink\b/g) ?? []
    expect(matches).toHaveLength(1)
    expect(page).toContain('href="/dashboard/doctor/withdrawals"')
    expect(page).toContain("t('withdrawLink')")
    expect(page).toContain('mb-8')
  })

  it('prevents duplicate doctor title prefix in withdrawal rows', () => {
    expect(formatDoctorWithdrawalName('د. Y91990', '(معاينة)')).toBe('د. Y91990 (معاينة)')
    expect(formatDoctorWithdrawalName('أحمد', 'سالم')).toBe('د. أحمد سالم')
    expect(formatDoctorWithdrawalName('Dr. Sara', 'Ali')).toBe('Dr. Sara Ali')
  })

  it('defines doctorHub.withdrawLink and all 4 group labels in every locale', () => {
    for (const locale of ['ar', 'en', 'fr', 'es', 'de', 'tr', 'ru', 'zh']) {
      const json = JSON.parse(read(`src/messages/${locale}.json`))
      expect(json.doctorHub?.withdrawLink).toBeTruthy()
      for (const group of ['clinical', 'practice', 'finance', 'account']) {
        expect(json.doctorHub?.groups?.[group]).toBeTruthy()
      }
    }
  })
})
