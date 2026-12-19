export type HomeIconName =
  | 'stethoscope'
  | 'hospital'
  | 'flask'
  | 'pill'
  | 'calendar'
  | 'bolt'
  | 'star'
  | 'shield'
  | 'lock'
  | 'search'
  | 'pin'
  | 'file'
  | 'plus'
  | 'crown'
  | 'settings'
  | 'megaphone'
  | 'eye'
  | 'heart'
  | 'baby'
  | 'brain'
  | 'bone'
  | 'sparkle'
  | 'activity'
  | 'microscope'
  | 'leaf'
  | 'user'

interface HomeIconProps {
  name: HomeIconName
  className?: string
  filled?: boolean
}

export default function HomeIcon({
  name,
  className = 'w-5 h-5',
  filled = false,
}: HomeIconProps) {
  const base = {
    className,
    viewBox: '0 0 24 24',
    fill: filled ? 'currentColor' : 'none',
    stroke: 'currentColor',
    strokeWidth: filled ? 1.2 : 1.8,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true,
  }

  switch (name) {
    case 'stethoscope':
      return (
        <svg {...base}>
          <path d="M6 4v5a4 4 0 008 0V4" />
          <path d="M10 13v2a5 5 0 0010 0v-2" />
          <circle cx="20" cy="11" r="2" />
          <path d="M4 4h4M12 4h4" />
        </svg>
      )
    case 'hospital':
      return (
        <svg {...base}>
          <path d="M3 21h18M5 21V7l7-4 7 4v14" />
          <path d="M9 11h6M12 8v6M10 21v-4h4v4" />
        </svg>
      )
    case 'flask':
      return (
        <svg {...base}>
          <path d="M10 3v6l-5.5 9.2A2 2 0 006.2 21h11.6a2 2 0 001.7-2.8L14 9V3" />
          <path d="M8.5 3h7M7.5 15h9" />
        </svg>
      )
    case 'pill':
      return (
        <svg {...base}>
          <path d="M10.5 20.5a4.95 4.95 0 01-7-7l10-10a4.95 4.95 0 017 7l-10 10z" />
          <path d="M8.5 8.5l7 7" />
        </svg>
      )
    case 'calendar':
      return (
        <svg {...base}>
          <rect x="3" y="5" width="18" height="16" rx="2" />
          <path d="M16 3v4M8 3v4M3 10h18" />
        </svg>
      )
    case 'bolt':
      return (
        <svg {...base}>
          <path d="M13 2L4 14h7l-1 8 9-12h-7l1-8z" />
        </svg>
      )
    case 'star':
      return (
        <svg {...base}>
          <path d="M12 3.2l2.7 5.5 6.1.9-4.4 4.3 1 6.1L12 17.1 6.6 20l1-6.1-4.4-4.3 6.1-.9L12 3.2z" />
        </svg>
      )
    case 'shield':
      return (
        <svg {...base}>
          <path d="M12 3l7 3v6c0 4.5-3 7.7-7 9-4-1.3-7-4.5-7-9V6l7-3z" />
          <path d="M9 12l2 2 4-4" />
        </svg>
      )
    case 'lock':
      return (
        <svg {...base}>
          <rect x="4" y="11" width="16" height="10" rx="2" />
          <path d="M8 11V7a4 4 0 018 0v4" />
        </svg>
      )
    case 'search':
      return (
        <svg {...base}>
          <circle cx="11" cy="11" r="7" />
          <path d="M20 20l-3.5-3.5" />
        </svg>
      )
    case 'pin':
      return (
        <svg {...base}>
          <path d="M12 21s-6-5.3-6-10a6 6 0 1112 0c0 4.7-6 10-6 10z" />
          <circle cx="12" cy="11" r="2.2" />
        </svg>
      )
    case 'file':
      return (
        <svg {...base}>
          <path d="M5 4a2 2 0 012-2h7l5 5v13a2 2 0 01-2 2H7a2 2 0 01-2-2V4z" />
          <path d="M14 2v5h5M9 13h6M9 17h4" />
        </svg>
      )
    case 'plus':
      return (
        <svg {...base}>
          <path d="M12 5v14M5 12h14" />
        </svg>
      )
    case 'crown':
      return (
        <svg {...base}>
          <path d="M3 8l4.5 4L12 5l4.5 7L21 8l-2 10H5L3 8z" />
        </svg>
      )
    case 'settings':
      return (
        <svg {...base}>
          <circle cx="12" cy="12" r="3" />
          <path d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 11-2.83 2.83l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 11-4 0v-.09a1.65 1.65 0 00-1-1.51 1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 11-2.83-2.83l.06-.06a1.65 1.65 0 00.33-1.82 1.65 1.65 0 00-1.51-1H3a2 2 0 110-4h.09a1.65 1.65 0 001.51-1 1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 112.83-2.83l.06.06a1.65 1.65 0 001.82.33h.01a1.65 1.65 0 001-1.51V3a2 2 0 114 0v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 112.83 2.83l-.06.06a1.65 1.65 0 00-.33 1.82v.01a1.65 1.65 0 001.51 1H21a2 2 0 110 4h-.09a1.65 1.65 0 00-1.51 1z" />
        </svg>
      )
    case 'megaphone':
      return (
        <svg {...base}>
          <path d="M3 11v2a1 1 0 001 1h2l4 5h2l-2-5h3l7 4V6l-7 4H4a1 1 0 00-1 1z" />
        </svg>
      )
    case 'eye':
      return (
        <svg {...base}>
          <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
          <circle cx="12" cy="12" r="3" />
        </svg>
      )
    case 'heart':
      return (
        <svg {...base}>
          <path d="M12 20.5s-7-4.5-9-9a5.2 5.2 0 019-4.5 5.2 5.2 0 019 4.5c-2 4.5-9 9-9 9z" />
        </svg>
      )
    case 'baby':
      return (
        <svg {...base}>
          <circle cx="12" cy="12" r="8" />
          <path d="M9.5 10h.01M14.5 10h.01M9.5 15a3.5 3.5 0 005 0M12 4a2 2 0 012 2" />
        </svg>
      )
    case 'brain':
      return (
        <svg {...base}>
          <path d="M12 5a3 3 0 00-5.2-2A3.5 3.5 0 004 8a3.5 3.5 0 00.5 6.8A3.5 3.5 0 008 20a3 3 0 004-1V5z" />
          <path d="M12 5a3 3 0 015.2-2A3.5 3.5 0 0120 8a3.5 3.5 0 01-.5 6.8A3.5 3.5 0 0116 20a3 3 0 01-4-1V5z" />
        </svg>
      )
    case 'bone':
      return (
        <svg {...base}>
          <path d="M17 10c.7-.7 1.7-1 2.5-.7a2.5 2.5 0 011.2 3.3 2.5 2.5 0 01-2.2 3.9c-1 0-1.9-.5-2.3-1.4L9.1 8.9A2.5 2.5 0 017 7.6 2.5 2.5 0 013.3 5a2.5 2.5 0 013.3-1.2c.3.8 0 1.8-.7 2.5" />
          <path d="M16 14L8 6" />
        </svg>
      )
    case 'sparkle':
      return (
        <svg {...base}>
          <path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3z" />
          <path d="M19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8L19 16z" />
        </svg>
      )
    case 'activity':
      return (
        <svg {...base}>
          <path d="M3 12h4l3-7 4 14 3-7h4" />
        </svg>
      )
    case 'microscope':
      return (
        <svg {...base}>
          <path d="M6 18h12M9 18v-2a5 5 0 006-5l-4-4-2 2" />
          <path d="M12 4l4 4-3 3-4-4 3-3z" />
        </svg>
      )
    case 'leaf':
      return (
        <svg {...base}>
          <path d="M11 20A7 7 0 014 13C4 6 12 4 20 4c0 8-2 16-9 16z" />
          <path d="M4 20l9-9" />
        </svg>
      )
    case 'user':
    default:
      return (
        <svg {...base}>
          <circle cx="12" cy="8" r="4" />
          <path d="M4 20a8 8 0 0116 0" />
        </svg>
      )
  }
}
