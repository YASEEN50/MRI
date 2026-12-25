import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

function source(path: string) {
  return readFileSync(join(process.cwd(), path), 'utf8')
}

describe('top-bar notifications and mobile bottom nav', () => {
  it('shows the notification bell on mobile for every logged-in role', () => {
    const navbar = source('src/components/common/Navbar.tsx')
    expect(navbar).toContain('{isLoggedIn && <NotificationBell />}')
    expect(navbar).not.toMatch(/hidden[^"]*>\s*<NotificationBell/)
  })

  it('keeps the bell panel inside small viewports in RTL and LTR', () => {
    const bell = source('src/components/NotificationBell.tsx')
    expect(bell).toContain('fixed inset-x-3 top-[4.25rem]')
    expect(bell).toContain('sm:absolute')
    expect(bell).toContain('sm:end-0')
    expect(bell).toContain("t('ui.bellAria')")
    expect(bell).toContain('href="/notifications"')
  })

  it('declutters the crowded owner-preview top bar without dropping controls', () => {
    const navbar = source('src/components/common/Navbar.tsx')
    const language = source('src/components/i18n/LanguageDropdown.tsx')
    // Owner exit stays a button (preview-role POST), crown-only on phones.
    expect(navbar).toContain("fetch('/api/owner/preview-role'")
    expect(navbar).toContain('min-[480px]:hidden')
    // Language stays reachable on phones as a globe, label returns when wide.
    expect(language).toContain("variant === 'compact' ? 'hidden min-[480px]:inline'")
  })

  it('does not clip bottom-nav labels', () => {
    const bottomNav = source('src/components/common/MobileBottomNav.tsx')
    expect(bottomNav).toContain('h-[4.25rem]')
    expect(bottomNav).toContain('leading-[1.45]')
    expect(bottomNav).not.toContain('leading-none')
    // Spacer stays taller than the bar plus the safe-area inset.
    expect(bottomNav).toContain('h-[calc(4.75rem+env(safe-area-inset-bottom))]')
  })
})
