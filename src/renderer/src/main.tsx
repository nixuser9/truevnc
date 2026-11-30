import { createRoot } from 'react-dom/client'
import { App } from './app/App'
import './styles/index.css'

// No <StrictMode>-style double mounting concerns: the viewer opens its bridge
// session inside its own effect, so remounts are safe either way.
createRoot(document.getElementById('root')!).render(<App />)
