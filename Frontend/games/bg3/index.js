import { Boxes } from 'lucide-react'
import { definePlugin } from '../contract.js'
import backdrop from './assets/backdrop.webp'
import poster from './assets/poster.webp'
import { IntegrationPanel } from './IntegrationPanel.jsx'
import en from './locales/en.js'
import ru from './locales/ru.js'
import { ModpackPage } from './ModpackPage.jsx'

export default definePlugin({
  id: 'bg3',
  accent: 'bg3',
  assets: { poster, backdrop },
  IntegrationPanel,
  routes: [{ id: 'modpack', icon: Boxes, labelKey: 'routes.modpack', Page: ModpackPage }],
  locales: { ru, en },
})
