'use client'

import { LanguageDropdown } from '@/components/i18n/LanguageDropdown'

/** Small globe dropdown in the corner of login / signup screens. */
export function AuthLanguageBar() {
  return (
    <div className="flex items-center justify-end mb-3">
      <LanguageDropdown variant="compact" />
    </div>
  )
}
