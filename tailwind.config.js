/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    './src/pages/**/*.{js,ts,jsx,tsx,mdx}',
    './src/components/**/*.{js,ts,jsx,tsx,mdx}',
    './src/app/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ['var(--font-cairo)', 'var(--font-inter)', 'system-ui', 'sans-serif'],
      },
      colors: {
        /* Design 1 blend: medical teal-green trust, kept calm against
           the app's existing dark navy (not a loud replacement). */
        primary: {
          DEFAULT: '#0E7C86',
          50:  '#EFF8F5',
          100: '#DFF2EC',
          400: '#2FA8A0',
          500: '#0E7C86',
          600: '#0B6E6E',
          700: '#0A5A5A',
          900: '#073B4C',
        },
        medical: {
          DEFAULT: '#1D9E75',
          light: '#34C79A',
          mint: '#DFF2EC',
        },
        /* Pi purple: reserved for booking/payment CTAs and Pi amounts. */
        pi: {
          DEFAULT: '#6D3FA3',
          light: '#B18FE0',
          deep: '#55307F',
          soft: '#EFE7FA',
        },
        secondary: {
          DEFAULT: '#1A365D',
          light: '#243B53',
        },
        accent: {
          DEFAULT: '#2FBF9B',
          dim: '#1D9E75',
        },
        surface: {
          DEFAULT: '#101E28',
          elevated: '#16262F',
          card: 'rgba(255,255,255,0.03)',
        },
        background: {
          DEFAULT: '#08141C',
          deep: '#050D13',
        },
        success: { DEFAULT: '#22C55E', dim: '#16A34A' },
        warning: { DEFAULT: '#F59E0B', dim: '#D97706' },
        danger:  { DEFAULT: '#EF4444', dim: '#DC2626' },
        /* legacy alias — maps old emerald usage to primary */
        brand: {
          400: '#2FBF9B',
          500: '#0E7C86',
          600: '#0B6E6E',
        },
      },
      boxShadow: {
        card: '0 4px 24px rgba(11, 110, 110, 0.10)',
        'card-hover': '0 8px 32px rgba(11, 110, 110, 0.20)',
        glow: '0 0 40px rgba(47, 191, 155, 0.15)',
        'glow-primary': '0 0 30px rgba(14, 124, 134, 0.25)',
      },
      animation: {
        'fade-in': 'fadeIn 0.4s ease-out',
        'slide-up': 'slideUp 0.4s ease-out',
        'pulse-soft': 'pulseSoft 2s ease-in-out infinite',
      },
      keyframes: {
        fadeIn:  { '0%': { opacity: '0' }, '100%': { opacity: '1' } },
        slideUp: { '0%': { transform: 'translateY(12px)', opacity: '0' }, '100%': { transform: 'translateY(0)', opacity: '1' } },
        pulseSoft: { '0%, 100%': { opacity: '1' }, '50%': { opacity: '0.6' } },
      },
    },
  },
  plugins: [
    require('@tailwindcss/forms'),
  ],
}
