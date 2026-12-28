import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Versión de esta publicación: queda dentro de la app y en /version.json. Comparándolas, una app que quedó
// abierta se entera de que hay una nueva (src/lib/actualizar.ts).
const VERSION = process.env.FLOW_VERSION || process.env.VERCEL_GIT_COMMIT_SHA || String(Date.now())

// https://vite.dev/config/
export default defineConfig({
  define: { __FLOW_VERSION__: JSON.stringify(VERSION) },
  plugins: [react(), {
    name: 'flow-version',
    apply: 'build',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ v: VERSION }) })
    },
  }],
})
