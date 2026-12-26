import { backUp } from './backup.ts'
import app from './index.ts'

/** Entry point of the Worker: the API, and the nightly backup started by the cron trigger in wrangler.jsonc. */
export default {
  fetch: app.fetch,
  async scheduled(controller, env) {
    try {
      await backUp(env, new Date(controller.scheduledTime))
    } catch (error) {
      console.error(`backup failed: ${error}`)
      // Cloudflare then lists the run as failed.
      throw error
    }
  },
} satisfies ExportedHandler<Env>
