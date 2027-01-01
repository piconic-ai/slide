// The settings of the Worker `slide-preview`, where work is looked at before it is released
// (docs/dev/preview-site.md). They are those of the service, except for everything that is
// production's own: config.pure.test.ts refuses a name, an ID or a host of production here.
import { bindings, defineConfig, triggers } from 'cf/config'
// @ts-expect-error -- Node itself reads this file, and finds no file without its ending
import { application } from '../cloudflare.config.ts'

const HOST = 'preview.slide.community'

// The ID of the database, written here once the database is made.
const DATABASE_ID = '00000000-0000-0000-0000-000000000000'
// The audience tag of the application of Cloudflare Access that guards HOST, which is
// declared in the infrastructure repository. While it is empty, the site lets nobody in.
const ACCESS_AUD = ''

const {
  // No counts of use, no copies of the files, no pages of the operator, and no spending
  // limit shared with production.
  ANALYTICS: _analytics,
  UPLOADS_BACKUP: _backup,
  OPERATOR_ORIGIN: _operator,
  TRANSLATION_AI_GATEWAY: _gateway,
  ...env
} = application.worker.env

/** A limiter counts by its namespace, which belongs to the account, not to a Worker. */
const limiters = Object.fromEntries(
  Object.entries(env).flatMap(([name, binding]) =>
    binding.type === 'rate-limit'
      ? [[name, { ...binding, namespace: `2${binding.namespace}` }]]
      : [],
  ),
)

export default defineConfig({
  ...application,
  worker: {
    ...application.worker,
    name: 'slide-preview',
    entrypoint: 'src/worker-routes.ts',
    workersDev: false,
    previewUrls: false,
    domains: [HOST],
    // The slides' own hosts, d-<id>-preview.slideusercontent.com. Nothing runs by the clock.
    triggers: [
      triggers.fetch({
        pattern: '*-preview.slideusercontent.com/*',
        zone: 'slideusercontent.com',
      }),
    ],
    env: {
      ...env,
      ...limiters,
      DB: bindings.d1({ name: 'slide-preview', id: DATABASE_ID }),
      UPLOADS: bindings.r2({ name: 'slide-preview-uploads' }),
      PUBLIC_ORIGIN: bindings.text(`https://${HOST}`),
      CONTENT_ORIGIN: bindings.text('https://*-preview.slideusercontent.com'),
      ACCESS_AUD: bindings.text(ACCESS_AUD),
      OPEN_SIGNUP: bindings.text('on'),
    },
  },
})
