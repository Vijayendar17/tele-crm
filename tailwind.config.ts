import type { Config } from 'tailwindcss';

const config: Config = {
  darkMode: 'class',
  content: ['./app/**/*.{ts,tsx}', './components/**/*.{ts,tsx}', './lib/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        // Surfaces: 950 = app background, 900 = sidebar, 800/700/600 = elevated layers
        ink: {
          950: '#090b10',
          900: '#07090d',
          800: '#0f1218',
          700: '#151a22',
          600: '#1c222c',
        },
        // Accent names are kept for backwards compatibility; cyan is the only brand accent.
        neon: {
          cyan: '#22d3ee',
          violet: '#a78bfa',
          emerald: '#34d399',
          rose: '#fb7185',
          amber: '#fbbf24',
        },
      },
      fontFamily: {
        sans: ['var(--font-sans)', 'ui-sans-serif', 'system-ui'],
        mono: ['var(--font-mono)', 'ui-monospace', 'SFMono-Regular'],
      },
      boxShadow: {
        // Legacy "glow" tokens are intentionally subdued now (flat, premium look).
        glow: '0 0 0 1px rgba(34,211,238,0.22)',
        'glow-violet': '0 0 0 1px rgba(167,139,250,0.22)',
        'glow-rose': '0 0 0 1px rgba(251,113,133,0.25)',
        glass: '0 1px 2px rgba(0,0,0,0.35), inset 0 1px 0 0 rgba(255,255,255,0.025)',
        popover: '0 12px 32px -8px rgba(0,0,0,0.65), 0 0 0 1px rgba(255,255,255,0.06)',
      },
      keyframes: {
        'pulse-ring': {
          '0%': { transform: 'scale(0.9)', opacity: '0.6' },
          '100%': { transform: 'scale(1.6)', opacity: '0' },
        },
        'fade-in': {
          from: { opacity: '0', transform: 'translateY(4px)' },
          to: { opacity: '1', transform: 'translateY(0)' },
        },
      },
      animation: {
        'pulse-ring': 'pulse-ring 1.6s cubic-bezier(0.2,0.6,0.4,1) infinite',
        'fade-in': 'fade-in 0.2s ease-out both',
      },
    },
  },
  plugins: [],
};

export default config;
