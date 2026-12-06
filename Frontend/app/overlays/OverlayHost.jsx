import { useNavigation } from '../navigation/NavigationContext.js'
import { AboutModal } from './AboutModal.jsx'

/** App-level overlays opened by key (navigation.overlay). */
export function OverlayHost() {
  const { overlay, closeOverlay } = useNavigation()
  return <AboutModal open={overlay === 'about'} onClose={closeOverlay} />
}
