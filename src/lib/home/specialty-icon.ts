import type { HomeIconName } from '@/components/home/HomeIcon'

const SPECIALTY_ICONS: Array<[string, HomeIconName]> = [
  ['طب عام', 'stethoscope'],
  ['general', 'stethoscope'],
  ['أطفال', 'baby'],
  ['pediatr', 'baby'],
  ['قلب', 'heart'],
  ['cardio', 'heart'],
  ['عظام', 'bone'],
  ['ortho', 'bone'],
  ['جلدية', 'sparkle'],
  ['derma', 'sparkle'],
  ['أسنان', 'sparkle'],
  ['dental', 'sparkle'],
  ['نفس', 'brain'],
  ['psych', 'brain'],
  ['عيون', 'eye'],
  ['ophthal', 'eye'],
  ['نساء', 'heart'],
  ['gyn', 'heart'],
  ['تجميل', 'sparkle'],
  ['plastic', 'sparkle'],
  ['باطنة', 'activity'],
  ['internal', 'activity'],
  ['جراحة', 'microscope'],
  ['surgery', 'microscope'],
  ['أنف', 'activity'],
  ['ent', 'activity'],
  ['تغذية', 'leaf'],
  ['nutrition', 'leaf'],
]

export function specialtyIcon(name: string): HomeIconName {
  const lower = name.toLowerCase()
  for (const [key, icon] of SPECIALTY_ICONS) {
    if (lower.includes(key.toLowerCase()) || name.includes(key)) return icon
  }
  return 'stethoscope'
}
