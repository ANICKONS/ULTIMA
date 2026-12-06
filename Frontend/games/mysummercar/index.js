import { definePlugin } from '../contract.js'
import backdrop from './assets/backdrop.webp'
import poster from './assets/poster.webp'
import { IntegrationPanel } from './IntegrationPanel.jsx'
import en from './locales/en.js'
import ru from './locales/ru.js'

export default definePlugin({
  id: 'mysummercar',
  accent: 'mysummercar',
  assets: { poster, backdrop },
  IntegrationPanel,
  routes: [],
  locales: { ru, en },
})
