import '@fontsource-variable/inter'
import '@fontsource/noto-naskh-arabic/400.css'
import '@fontsource/noto-naskh-arabic/500.css'
import '@fontsource/noto-naskh-arabic/700.css'
import './styles/globals.css'
import './i18n' // initialise translations and set <html lang/dir> before the first render

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './app/App'
import { applyTheme, getStoredTheme } from './lib/utils/theme'

applyTheme(getStoredTheme()) // avoid a light-theme flash before React mounts

const container = document.getElementById('root')
if (!container) throw new Error('Root element #root not found')

createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
