import preset from './Frontend/design/tokens/preset.js'

/** @type {import('tailwindcss').Config} */
export default {
  presets: [preset],
  content: ['./index.html', './Frontend/**/*.{js,jsx}'],
}
