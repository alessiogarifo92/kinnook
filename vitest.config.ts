import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    projects: [
      {
        plugins: [react()],
        test: {
          name: 'app',
          environment: 'jsdom',
          include: ['src/**/*.test.{ts,tsx}', 'sw/**/*.test.ts'],
          setupFiles: ['src/test-setup.ts'],
        },
      },
      {
        test: { name: 'scripts', environment: 'node', include: ['scripts/**/*.test.ts', 'dev/**/*.test.ts'] },
      },
      {
        // Runs inside workerd with a local D1 database; no Cloudflare account involved.
        plugins: [
          cloudflareTest(async () => ({
            remoteBindings: false,
            wrangler: { configPath: './wrangler.jsonc' },
            miniflare: {
              bindings: {
                TEST_MIGRATIONS: await readD1Migrations('./migrations'),
                EMAIL_HASH_SECRET: 'test-email-hash-secret-0123456789',
                RECOVERY_SECRET: 'test-recovery-secret-0123456789',
                // Tests replace what sends; without an account nothing would get there.
                GMAIL_USER: 'kinnook@example.com',
                GMAIL_APP_PASSWORD: 'test',
              },
            },
          })),
        ],
        test: {
          name: 'worker',
          include: ['worker/**/*.test.ts'],
          setupFiles: ['worker/test/apply-migrations.ts'],
        },
      },
    ],
  },
})
