import { existsSync } from 'node:fs'
import { defineConfig, devices } from '@playwright/test'

// The iPhone project needs WebKit (installed in CI). Where only Chromium exists, run
// `PW_IPHONE_BROWSER=chromium npm run test:e2e`: same viewport and touch, not the same engine.
const iphoneBrowser = process.env.PW_IPHONE_BROWSER === 'chromium' ? 'chromium' : 'webkit'

// The Worker under test and e2e/helpers.ts must agree on the setup secret. Wrangler prefers .dev.vars to the
// environment, so a local one is used when it exists; CI needs no repository secret.
if (existsSync('.dev.vars')) process.loadEnvFile('.dev.vars')
process.env.SETUP_SECRET ||= 'e2e-setup-secret'

const baseURL = 'http://localhost:4173'

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: 'list',
  use: { baseURL, trace: 'on-first-retry' },
  projects: [
    { name: 'pixel', use: { ...devices['Pixel 7'] } },
    { name: 'iphone', use: { ...devices['iPhone 15'], browserName: iphoneBrowser } },
  ],
  webServer: {
    // The production build in the Workers runtime, with a local D1 database.
    command: 'npm run build && npm run preview',
    url: `${baseURL}/api/health`,
    timeout: 120_000,
  },
})
