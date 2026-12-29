import { existsSync } from 'node:fs'
import { defineConfig, devices } from '@playwright/test'

// The iPhone project needs WebKit (installed in CI). Where only Chromium exists, run
// `PW_IPHONE_BROWSER=chromium npm run test:e2e`: same viewport and touch, not the same engine.
const iphoneBrowser = process.env.PW_IPHONE_BROWSER === 'chromium' ? 'chromium' : 'webkit'

// The Worker under test and the specs must agree on the secrets. Wrangler prefers .dev.vars to the environment, so a
// local one is used when it exists; CI needs no repository secrets.
if (existsSync('.dev.vars')) process.loadEnvFile('.dev.vars')
process.env.EMAIL_HASH_SECRET ||= 'e2e-email-hash-secret-0123456789'
process.env.RECOVERY_SECRET ||= 'e2e-recovery-secret-0123456789'

// vite.config.ts serves the preview on the same port.
const port = Number(process.env.E2E_PORT || 4173)
const baseURL = `http://localhost:${port}`

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: 'list',
  use: { baseURL, trace: 'on-first-retry' },
  projects: [
    { name: 'pixel', use: { ...devices['Pixel 7'] } },
    {
      name: 'iphone',
      // Playwright supports service workers only in Chromium; in WebKit the app runs without one.
      use: { ...devices['iPhone 15'], browserName: iphoneBrowser, serviceWorkers: iphoneBrowser === 'webkit' ? 'block' : 'allow' },
    },
  ],
  webServer: {
    // The production build in the Workers runtime, with a local D1 database.
    command: 'npm run build && npm run preview',
    // The emails go to a mailbox of the preview server, which the specs read (dev/mailbox.ts).
    env: { LOCAL_MAIL_PORT: String(port + 10_000), E2E: '1' },
    url: `${baseURL}/api/health`,
    timeout: 120_000,
  },
})
