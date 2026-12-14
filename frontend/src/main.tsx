import './index.css'
import './i18n'

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

import { App } from './App'
import { installChunkReload } from './lib/chunkReload'

installChunkReload()

const rootElement = document.getElementById('root')
if (rootElement === null) {
  throw new Error('#root bulunamadı')
}

createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
