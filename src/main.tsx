import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import '@fontsource-variable/atkinson-hyperlegible-next/wght.css'
import '@fontsource/atkinson-hyperlegible-mono/500.css'
import './style.css'
import { App } from './App.tsx'
createRoot(document.getElementById('root')!).render(<BrowserRouter><App /></BrowserRouter>)
