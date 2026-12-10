import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { langReady } from './i18n'
import { startObserver } from './observer/engine'
import './styles.css'

startObserver()

const root = document.getElementById('root')
// The saved language's messages first (a small chunk), so the first paint is in that language.
if (root)
  void langReady.then(() =>
    createRoot(root).render(
      <StrictMode>
        <App />
      </StrictMode>,
    ),
  )