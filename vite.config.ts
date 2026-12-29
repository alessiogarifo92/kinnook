import { cloudflare } from '@cloudflare/vite-plugin'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { mailbox } from './dev/mailbox.ts'
import { serviceWorker } from './sw/plugin.ts'

export default defineConfig(({ command, isPreview }) => {
  // Where the local Worker sends its emails instead of Gmail (dev/mailbox.ts). `npm run dev` always does; a build only when
  // playwright.config.ts asks for it, so one made to be deployed knows nothing of it.
  const mailPort = Number(process.env.LOCAL_MAIL_PORT || (command === 'serve' && !isPreview ? 2525 : 0))
  return {
    plugins: [
      ...(mailPort ? [mailbox(mailPort)] : []),
      react(),
      cloudflare(mailPort ? { config: ({ vars }) => ({ vars: { ...vars, LOCAL_MAIL_PORT: String(mailPort) } }) } : {}),
      serviceWorker(),
    ],
    // E2E_PORT lets several checkouts run the browser tests at the same time.
    preview: { port: Number(process.env.E2E_PORT || 4173), strictPort: true },
  }
})
