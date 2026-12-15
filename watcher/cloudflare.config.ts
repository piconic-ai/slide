// The watcher: a Worker of its own that checks the service's pages from
// outside (docs/dev/alerts.md). It shares no code with the service and no
// resource: if the service, its D1 or its R2 fail, this still runs.
// Build and deploy by hand (docs/dev/alerts-runbook.md):
// `vite build watcher`, then `cf deploy --prebuilt` inside watcher/. Mode
// `check` is a copy for checking that a notice reaches Discord.
import { bindings, defineConfig, exports, triggers } from 'cf/config'

const accountId = 'e680616185a3b617a32987a6571991b7'

function watcher(name: string, urls: Record<string, string>) {
  return {
    accountId,
    worker: {
      name,
      entrypoint: './src/index.ts',
      compatibilityDate: '2026-11-05',
      // The watcher answers no request: it only runs on its Cron Trigger.
      // Neither a workers.dev address nor preview addresses are opened for it.
      workersDev: false,
      previewUrls: false,
      observability: { enabled: true },
      // Every five minutes (D-57).
      triggers: [triggers.scheduled({ schedule: '*/5 * * * *' })],
      // What each address's checks have come to. A Durable Object with its own
      // storage: nothing to create beforehand.
      exports: { WatchState: exports.durableObject({ storage: 'sqlite' }) },
      env: {
        STATE: bindings.durableObject({
          worker: name,
          exportName: 'WatchState',
        }),
        // The three addresses to check. Secret: DISCORD_WEBHOOK_URL (set with
        // `cf workers secrets update DISCORD_WEBHOOK_URL --worker <name>`).
        WATCH_URLS: bindings.json(urls),
        // Optional: failuresToTell (2), throttleSeconds (3600), timeoutMs (5000).
        WATCH_SETTINGS: bindings.json({}),
      },
    },
  }
}

export default defineConfig(({ mode }) =>
  mode === 'check'
    ? // A copy of the watcher for checking that a notice reaches Discord, without
      // touching the real one (docs/dev/alerts-runbook.md). Its addresses cannot
      // be opened (`.invalid` never resolves), so its checks fail and, after two
      // in a row, it tells Discord. It is a Worker of its own, with its own
      // memory, so the real watcher and its settings are left as they are.
      // Deploy it from a clean checkout of a pushed commit like any other
      // deploy, point its secret at a test channel, and delete it when the
      // check is done.
      watcher('slide-watcher-check', {
        top: 'https://watcher-check.invalid/',
        viewer: 'https://watcher-check.invalid/',
        content: 'https://watcher-check.invalid/',
      })
    : // The viewer and content addresses name pages that do not exist: a 404
      // from the service shows that its Worker and D1 answer. Change them to a
      // public slide's addresses if a real page is wanted.
      watcher('slide-watcher', {
        top: 'https://slide.community/',
        viewer: 'https://slide.community/@healthcheck/watcher',
        content: 'https://d-healthcheck.slideusercontent.com/',
      }),
)
