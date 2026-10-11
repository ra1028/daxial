import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '../index.css'
import { App } from '../ui/App'
import type { Connector } from './connectors'
import { KeyboardStore } from './keyboard-store'

export function mount(connectors: Connector[]): void {
  const store = new KeyboardStore()
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App store={store} connectors={connectors} />
    </StrictMode>,
  )
}
