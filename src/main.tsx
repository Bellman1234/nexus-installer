import { createRoot } from 'react-dom/client'
import { App } from './App.tsx'
import { NexusProvider } from './hooks/useNexus.tsx'
import './index.css'

const snapshot = await window.nexus.getSnapshot()
createRoot(document.getElementById('root')!).render(
  <NexusProvider snapshot={snapshot}>
    <App />
  </NexusProvider>,
)
