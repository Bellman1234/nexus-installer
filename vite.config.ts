import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import electron from 'vite-plugin-electron/simple'

const contentSecurityPolicy =
  "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; base-uri 'none'; form-action 'none'"

export default defineConfig({
  base: './',
  plugins: [
    {
      // Build only, because hot reload needs inline scripts and a web socket.
      name: 'content-security-policy',
      apply: 'build',
      transformIndexHtml: () => [
        { tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: contentSecurityPolicy }, injectTo: 'head-prepend' },
      ],
    },
    react(),
    tailwindcss(),
    electron({
      main: {
        entry: 'electron/main.ts',
        // The plugin's default adds --no-sandbox, which would hide sandbox problems during development.
        onstart: ({ startup }) => void startup(['.']),
      },
      preload: {
        input: 'electron/preload.ts',
        // A sandboxed preload script has to be CommonJS.
        vite: { build: { rolldownOptions: { output: { format: 'cjs', entryFileNames: 'preload.cjs' } } } },
      },
    }),
  ],
})
