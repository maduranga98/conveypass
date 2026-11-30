import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from '@/app/App'
import { installGlobalErrorLogging } from '@/lib/clientErrors'
import { captureInstallPrompt } from '@/pwa/install'
import { registerServiceWorker } from '@/pwa/register'
import './index.css'

// Before the first render: Chrome may offer the install prompt right away (see pwa/install.ts).
captureInstallPrompt()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

installGlobalErrorLogging()
registerServiceWorker()
