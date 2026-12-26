import { cloudflare } from '@cloudflare/vite-plugin'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react(), cloudflare()],
  // E2E_PORT lets several checkouts run the browser tests at the same time.
  preview: { port: Number(process.env.E2E_PORT || 4173), strictPort: true },
})
