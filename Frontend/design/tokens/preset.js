import plugin from 'tailwindcss/plugin'

/** Tailwind preset over the CSS variables in tokens.css. */

const rgb = (name) => `rgb(var(--${name}) / <alpha-value>)`

/**
 * Floating elements (tooltips, popovers, menus) use CSS anchor positioning, so nothing is
 * measured in JS. The trigger carries `data-anchor` (anchor-name: var(--anchor)); the floating
 * element gets `anchored` (position-anchor: var(--anchor)) plus one placement class.
 */
const PLACEMENTS = {
  top: { area: 'top', gap: 'margin-bottom', flip: 'flip-block' },
  bottom: { area: 'bottom', gap: 'margin-top', flip: 'flip-block' },
  left: { area: 'left', gap: 'margin-right', flip: 'flip-inline' },
  right: { area: 'right', gap: 'margin-left', flip: 'flip-inline' },
  'top-start': { area: 'top span-right', gap: 'margin-bottom', flip: 'flip-block, flip-inline' },
  'bottom-start': { area: 'bottom span-right', gap: 'margin-top', flip: 'flip-block, flip-inline' },
  'bottom-end': { area: 'bottom span-left', gap: 'margin-top', flip: 'flip-block, flip-inline' },
  'right-start': { area: 'right span-bottom', gap: 'margin-left', flip: 'flip-inline, flip-block' },
  'left-start': { area: 'left span-bottom', gap: 'margin-right', flip: 'flip-inline, flip-block' },
}

const anchorPlugin = plugin(({ addBase, addUtilities, addVariant }) => {
  addBase({ '[data-anchor]': { 'anchor-name': 'var(--anchor)' } })
  addUtilities({
    // position-visibility already defaults to hiding the element when its anchor scrolls away.
    '.anchored': {
      position: 'fixed',
      margin: '0',
      'position-anchor': 'var(--anchor)',
    },
    ...Object.fromEntries(
      Object.entries(PLACEMENTS).map(([name, { area, gap, flip }]) => [
        `.place-${name}`,
        { 'position-area': area, [gap]: '6px', 'position-try-fallbacks': flip },
      ]),
    ),
  })
  // Electron window drag regions.
  addUtilities({
    '.app-drag': { '-webkit-app-region': 'drag' },
    '.app-no-drag': { '-webkit-app-region': 'no-drag' },
    '.content-container': { container: 'content / inline-size' },
  })
  // The content area (page + dock) is a size container; `wide:` applies when the page would
  // still be at least 720px with the dock open (720 + 320).
  addVariant('wide', '@container content (min-width: 1040px)')
})

/** @type {import('tailwindcss').Config} */
export default {
  content: [],
  theme: {
    colors: {
      transparent: 'transparent',
      current: 'currentColor',
      black: '#000',
      white: '#fff',
      bg: rgb('bg'),
      surface: { 1: rgb('surface-1'), 2: rgb('surface-2'), 3: rgb('surface-3'), 4: rgb('surface-4') },
      line: {
        subtle: 'rgb(var(--line-subtle))',
        DEFAULT: 'rgb(var(--line))',
        strong: 'rgb(var(--line-strong))',
      },
      fg: { DEFAULT: rgb('fg'), 2: rgb('fg-2'), 3: rgb('fg-3'), 4: rgb('fg-4') },
      accent: { DEFAULT: rgb('accent'), fg: rgb('accent-fg') },
      success: rgb('success'),
      warning: rgb('warning'),
      danger: rgb('danger'),
      info: rgb('info'),
    },
    fontFamily: {
      sans: ['"IBM Plex Sans"', '"Segoe UI Variable"', '"Segoe UI"', 'system-ui', 'sans-serif'],
      mono: ['"IBM Plex Mono"', 'Consolas', 'ui-monospace', 'monospace'],
    },
    fontSize: {
      caption: ['11px', { lineHeight: '14px', fontWeight: '500' }],
      label: ['12px', { lineHeight: '16px', fontWeight: '500' }],
      body: ['13px', { lineHeight: '20px', fontWeight: '400' }],
      'body-lg': ['14px', { lineHeight: '20px', fontWeight: '400' }],
      title: ['16px', { lineHeight: '22px', fontWeight: '600' }],
      heading: ['20px', { lineHeight: '28px', fontWeight: '600' }],
      display: ['28px', { lineHeight: '34px', fontWeight: '600' }],
    },
    borderRadius: {
      none: '0',
      sm: 'var(--r-sm)',
      DEFAULT: 'var(--r-md)',
      md: 'var(--r-md)',
      lg: 'var(--r-lg)',
      xl: 'var(--r-xl)',
      full: '9999px',
    },
    boxShadow: {
      none: 'none',
      pop: 'var(--shadow-pop)',
      modal: 'var(--shadow-modal)',
    },
    zIndex: {
      0: '0',
      titlebar: 'var(--z-titlebar)',
      chrome: 'var(--z-chrome)',
      popover: 'var(--z-popover)',
      overlay: 'var(--z-overlay)',
      modal: 'var(--z-modal)',
      toast: 'var(--z-toast)',
    },
    transitionDuration: {
      0: '0ms',
      fast: 'var(--dur-fast)',
      DEFAULT: 'var(--dur-base)',
      base: 'var(--dur-base)',
      slow: 'var(--dur-slow)',
    },
    transitionTimingFunction: {
      DEFAULT: 'var(--ease-standard)',
      standard: 'var(--ease-standard)',
      enter: 'var(--ease-enter)',
      exit: 'var(--ease-exit)',
    },
    extend: {
      spacing: {
        titlebar: 'var(--titlebar-h)',
        sidebar: 'var(--sidebar-w)',
        'sidebar-collapsed': 'var(--sidebar-w-collapsed)',
        dock: 'var(--dock-w)',
        'dock-collapsed': 'var(--dock-w-collapsed)',
      },
      keyframes: {
        'fade-in': { from: { opacity: '0' }, to: { opacity: '1' } },
        'pop-in': {
          from: { opacity: '0', transform: 'translateY(4px) scale(0.98)' },
          to: { opacity: '1', transform: 'none' },
        },
        'toast-in': {
          from: { opacity: '0', transform: 'translateX(12px)' },
          to: { opacity: '1', transform: 'none' },
        },
        indeterminate: {
          from: { transform: 'translateX(-100%)' },
          to: { transform: 'translateX(340%)' },
        },
      },
      animation: {
        'fade-in': 'fade-in var(--dur-base) var(--ease-standard) both',
        'pop-in': 'pop-in var(--dur-fast) var(--ease-enter) both',
        'modal-in': 'pop-in var(--dur-base) var(--ease-enter) both',
        'toast-in': 'toast-in var(--dur-base) var(--ease-enter) both',
        indeterminate: 'indeterminate 1.4s var(--ease-standard) infinite',
      },
    },
  },
  plugins: [anchorPlugin],
}
