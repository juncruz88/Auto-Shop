import { cloudflare } from '@cloudflare/vite-plugin'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react(), tailwindcss(), cloudflare()],
  server: { port: 5173, strictPort: false },
  // A normal build gets false, so the save tests are not in the app at all.
  define: { __TALLY_TEST__: JSON.stringify(process.env.VITE_TALLY_TEST === '1') },
})
