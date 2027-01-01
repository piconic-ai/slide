// The settings of the Worker `slide-preview`, where work is looked at before it is released
// (docs/dev/preview-site.md). They are those of the service, except for everything that is
// production's own: config.pure.test.ts refuses a name, an ID or a host of production here.
import { bindings, defineConfig, triggers } from 'cf/config'
// @ts-expect-error -- Node itself reads this file, and finds no file without its ending
import { application } from '../cloudflare.config.ts'

const HOST = 'preview.slide.community'

const DATABASE_ID = '3e9838a5-1aba-4368-911c-21586edcda8e'
// The audience tag of the application of Cloudflare Access that guards HOST. Who may pass
// is its policy, not anything here. Without a tag the site lets nobody in.
const ACCESS_AUD =
  '15c73b182d1b2d759540060fafd0faea33eb1fd68c491373ed17fe0c72160b99'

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
      // Enough to read the sample in another language many times over. What was used is
      // kept with the sample, so each deploy begins anew.
      TRANSLATION_LIMITS: bindings.json({
        ...env.TRANSLATION_LIMITS.value,
        monthlyBudgetUnits: 50,
        authorMonthlyBudgetUnits: 50,
      }),
    },
  },
})
