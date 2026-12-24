import { describe, expect, it } from 'vitest'
import { nextNavStack, previousNavRoute } from '@/lib/navigation/nav-history'

describe('nav history stack', () => {
  it('pushes forward routes and ignores repeats', () => {
    expect(nextNavStack(['/'], '/doctors', false)).toEqual(['/', '/doctors'])
    expect(nextNavStack(['/', '/doctors'], '/doctors', false)).toEqual(['/', '/doctors'])
  })

  it('pops back to the earlier entry on browser/Pi back', () => {
    const stack = ['/', '/dashboard/doctor/schedule', '/dashboard/case/apt-1']
    expect(nextNavStack(stack, '/dashboard/doctor/schedule', true)).toEqual([
      '/',
      '/dashboard/doctor/schedule',
    ])
  })

  it('previous route is the entry before current', () => {
    const stack = ['/dashboard/doctor/schedule?appointmentId=apt-1', '/dashboard/doctor/prescription/apt-1?from=schedule']
    expect(previousNavRoute(stack, '/dashboard/doctor/prescription/apt-1?from=schedule')).toBe(
      '/dashboard/doctor/schedule?appointmentId=apt-1',
    )
    expect(previousNavRoute(['/only'], '/only')).toBeNull()
    expect(previousNavRoute([], '/x')).toBeNull()
  })
})
