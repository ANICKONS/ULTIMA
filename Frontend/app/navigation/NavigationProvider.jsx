import { useMemo, useReducer } from 'react'
import { NavigationContext } from './NavigationContext.js'
import { initialNavigation, navigationReducer } from './navigationReducer.js'

export function NavigationProvider({ children }) {
  const [state, dispatch] = useReducer(navigationReducer, initialNavigation)
  const value = useMemo(
    () => ({
      ...state,
      navigate: (route) => dispatch({ type: 'navigate', route }),
      openOverlay: (overlay) => dispatch({ type: 'openOverlay', overlay }),
      closeOverlay: () => dispatch({ type: 'closeOverlay' }),
    }),
    [state],
  )
  return <NavigationContext value={value}>{children}</NavigationContext>
}
