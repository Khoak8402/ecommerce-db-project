import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router'
import { App } from './App'
import { PersonaProvider } from './context/PersonaContext'
import { ToastProvider } from './context/ToastContext'
import './index.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <ToastProvider>
        <PersonaProvider>
          <App />
        </PersonaProvider>
      </ToastProvider>
    </BrowserRouter>
  </StrictMode>,
)
