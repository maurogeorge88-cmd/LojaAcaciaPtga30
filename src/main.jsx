import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.jsx'
import './index.css'
import './styles/globals.css'
import { instalarAbrirPdfEmNovaAba } from './utils/abrirPdfEmNovaAba'
import AvisoNovaVersao from './components/mobile/AvisoNovaVersao.jsx'

instalarAbrirPdfEmNovaAba()

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
    <AvisoNovaVersao />
  </React.StrictMode>,
)
