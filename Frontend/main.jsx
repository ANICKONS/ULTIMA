import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { AppProviders } from '@app/AppProviders.jsx'
import { AppShell } from '@app/AppShell.jsx'
import './styles/index.css'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <AppProviders>
      <AppShell />
    </AppProviders>
  </StrictMode>,
)
