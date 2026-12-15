import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { readFileSync } from 'node:fs'

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf-8'))

// Identificação deste build (data/hora). A mesma marca vai dentro do app e no arquivo /version.json,
// que o celular consulta para saber se existe versão nova publicada (ver AvisoNovaVersao.jsx).
const BUILD = new Date().toISOString()
const COMMIT = (process.env.VERCEL_GIT_COMMIT_SHA || '').slice(0, 7)

const gerarVersionJson = () => ({
  name: 'gerar-version-json',
  apply: 'build',
  generateBundle() {
    this.emitFile({
      type: 'asset',
      fileName: 'version.json',
      source: JSON.stringify({ versao: pkg.version || '', build: BUILD, commit: COMMIT }),
    })
  },
})

// Versão automática mostrada na tela Sobre: data/hora do build + código do commit (Vercel)
export default defineConfig({
  plugins: [react(), gerarVersionJson()],
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version || ''),
    __APP_BUILD__: JSON.stringify(BUILD),
    __APP_COMMIT__: JSON.stringify(COMMIT),
  },
})

