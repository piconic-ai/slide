// The Worker settings, in the form `cf` and the Cloudflare Vite plugin read.
// The default mode is the application Worker; mode `service-assets` is the
// Worker that serves the old hashed assets of earlier releases from R2.
import { bindings, defineConfig, exports, triggers } from 'cf/config'

const accountId = 'e680616185a3b617a32987a6571991b7'

// Per-IP budgets per minute, applied by src/site/rate-limit-middleware.ts.
const limiter = (namespace: string, limit: number) =>
  bindings.rateLimit({ namespace, simple: { limit, period: 60 } })

/** Also what the preview site is made of (preview-site/cloudflare.config.ts). */
export const application = {
  accountId,
  worker: {
    name: 'slide',
    entrypoint: 'src/app/worker-routes.ts',
    compatibilityDate: '2026-11-05',
    compatibilityFlags: ['nodejs_als', 'nodejs_compat'],
    // Stored files and generation-keyed anonymous HTML sit behind the gateway.
    // The default entrypoint runs on every request so each one is authorized.
    // Cache keys name immutable bytes and a revision, so cached entries may
    // outlive a Worker version; this applies only where caching is enabled.
    cache: { enabled: false, crossVersionCache: true },
    exports: {
      AnonymousHome: exports.worker({ cache: { enabled: true } }),
      default: exports.worker({ cache: { enabled: false } }),
      ContentFiles: exports.worker({ cache: { enabled: true } }),
      // Screenshots of public decks' first slides; see src/covers.
      CoverShots: exports.worker({ cache: { enabled: true } }),
      TranslatedCoverShots: exports.worker({ cache: { enabled: true } }),
      // The covers of a list, made small from either; see src/covers.
      SmallCovers: exports.worker({ cache: { enabled: true } }),
      // Uploaded profile pictures; see src/profile/face-picture-store.ts.
      FacePictures: exports.worker({ cache: { enabled: true } }),
    },
    // The Worker runs first so a deployment origin never answers with the
    // service's own files; src/app/routes.tsx serves them on the management
    // host only. The directory of the files is the Vite `publicDir`.
    assets: { runWorkerFirst: true },
    // The management host, and the operator pages behind Cloudflare Access;
    // see src/operator.
    domains: ['slide.community', 'admin.slide.community'],
    triggers: [
      // Each deployment's own origin, d-<id>.slideusercontent.com. The domain
      // holds nothing but author files; see CONTENT_ORIGIN.
      triggers.fetch({
        pattern: '*.slideusercontent.com/*',
        zone: 'slideusercontent.com',
      }),
      // Provisional cadence for expiring sessions and sweeping orphaned objects.
      triggers.scheduled({ schedule: '17 * * * *' }),
    ],
    observability: { enabled: true, traces: { enabled: true } },
    env: {
      WORKER_VERSION: bindings.versionMetadata(),
      ASSETS: bindings.assets(),
      DB: bindings.d1({
        name: 'slide',
        id: '8461532c-0fca-4eea-9513-d0ff800c0385',
      }),
      UPLOADS: bindings.r2({ name: 'slide-uploads' }),
      // The daily copy of the stored slide files, kept for 30 days after the
      // original is gone (docs/dev/backup.md). The bucket must exist before
      // this is deployed, and it is private with no lifecycle rule.
      UPLOADS_BACKUP: bindings.r2({ name: 'slide-uploads-backup' }),
      // Counts of what is used, written by src/metrics (docs/dev/metrics.md).
      // The dataset is made by its first write. Without this binding the
      // service runs as before and the operator's metrics page says it is not
      // set up.
      ANALYTICS: bindings.analyticsEngineDataset({ name: 'slide_events' }),
      // Takes the cover of a deck that names no image of its own, through
      // @cloudflare/puppeteer.
      BROWSER: bindings.browser(),
      // Makes the covers of a list small. The free plan makes 5,000 images
      // small a month, each width of a cover counted once a month; after that
      // it refuses, and readers get the covers as they are (F44-AC54).
      IMAGES: bindings.images(),
      // Workers AI translates a page of a slide for a reader of another
      // language (F50).
      AI: bindings.ai({ dev: { remote: true } }),
      AUTH_RATE_LIMITER: limiter('1001', 30),
      UPLOAD_RATE_LIMITER: limiter('1002', 600),
      MANAGEMENT_RATE_LIMITER: limiter('1003', 120),
      // Readers of one talk often share a venue's address, and the author
      // asked that an event of over 10,000 readers behind one address is
      // never refused (2026-11-26; a stopgap until #495). See
      // docs/dev/service-basics.md.
      VIEWER_RATE_LIMITER: limiter('1004', 5000000),
      // Each view loads every file of the deck from its deployment origin.
      CONTENT_RATE_LIMITER: limiter('1005', 6000000),
      // New images of a deck's pages, counted per deployment, not per IP; see
      // PAGE_SHOTS_PER_MINUTE in src/covers/shot.ts.
      PAGE_SHOT_RATE_LIMITER: limiter('1006', 6),
      // The same in another language, counted per deployment and language.
      TRANSLATED_COVER_SHOT_RATE_LIMITER: limiter('1007', 1),
      TRANSLATED_PAGE_SHOT_RATE_LIMITER: limiter('1010', 6),
      // Requests to the multi-page translation stream, per client IP.
      TRANSLATION_STREAM_RATE_LIMITER: limiter('1009', 30),
      // Origin under which each deployment gets its own content origin. It
      // must be a different site from PUBLIC_ORIGIN.
      CONTENT_ORIGIN: bindings.text('https://slideusercontent.com'),
      // Origin of the management pages and share URLs.
      PUBLIC_ORIGIN: bindings.text('https://slide.community'),
      // Origin of the operator pages. Only this host answers with them, and
      // only to requests carrying a Cloudflare Access token for the team in
      // ACCESS_TEAM_DOMAIN and the application in ACCESS_AUD. Until those two
      // are set, the host answers every request as missing.
      OPERATOR_ORIGIN: bindings.text('https://admin.slide.community'),
      // The Cloudflare Access team and the audience tag of the application
      // that guards OPERATOR_ORIGIN; both are declared in the infrastructure
      // repository and neither is a secret. Who may pass is the application's
      // policy, not anything here. Changing either hands that decision to
      // another team or application, so the author confirms such a change
      // before it is merged.
      ACCESS_TEAM_DOMAIN: bindings.text(
        'https://piconic-ai.cloudflareaccess.com',
      ),
      ACCESS_AUD: bindings.text(
        '75d8648d91d36070a1a37d1c93374a597c2bf842c65f022d4ee004e2a39f3c91',
      ),
      // Overrides for src/uploads/limits.ts defaults. Limits and expiry apply
      // to new sessions; the receive lease applies to the next received file.
      UPLOAD_LIMITS: bindings.json({}),
      // Routes the translation model through this AI Gateway, which keeps no
      // log or cache of the sentences (F50-AC27). Without it the model is
      // called directly.
      TRANSLATION_AI_GATEWAY: bindings.text('slide-translation'),
      // Streaming page translations: "on" enables them for all public
      // viewers. Empty disables them; comma-separated handle/slug pairs (no
      // leading @) enable select decks.
      TRANSLATION_STREAM: bindings.text('on'),
      // Translated top-page covers: "on" enables them. Empty disables them.
      TRANSLATED_COVER_SHOTS: bindings.text('on'),
      // Limits and prices of automatic translation (F50). One of them missing
      // keeps the feature off. The owner accepts that posted sentences are
      // not checked against the slide; without that flag the feature is off.
      TRANSLATION_LIMITS: bindings.json({
        uncheckedSentencesAccepted: true,
        monthlyBudgetUnits: 2000,
        authorMonthlyBudgetUnits: 200,
        unitsPerMillionChars: 450,
        authorWindowSeconds: 3600,
        authorPagesPerWindow: 500,
        maxSentences: 200,
        maxSentenceChars: 2000,
        maxTotalChars: 10000,
      }),
    },
  },
}

// Serves the hashed assets of earlier releases for the pages that are still
// open, from the R2 bucket the release script fills. See
// src/service-assets/routes.ts.
const SERVICE_ASSET_ROUTES = [
  'components/assets/*',
  'article-edit.js',
  'embed.js',
  'external-viewer.js',
  'favicon.svg',
  'share.js',
  'styles.css',
  'tokens.css',
  'uno.css',
  'welcome.js',
]

const serviceAssets = {
  accountId,
  worker: {
    name: 'slide-service-assets',
    entrypoint: 'src/service-assets/routes.ts',
    compatibilityDate: '2026-11-05',
    workersDev: false,
    previewUrls: false,
    // The directory of the files is the Vite `publicDir` (dist/service-assets).
    assets: {
      htmlHandling: 'none' as const,
      notFoundHandling: 'none' as const,
    },
    triggers: SERVICE_ASSET_ROUTES.map((path) =>
      triggers.fetch({
        pattern: `slide.community/${path}`,
        zone: 'slide.community',
      }),
    ),
    env: {
      ARCHIVE: bindings.r2({ name: 'slide-service-asset-archive' }),
    },
  },
}

// `cf workers types` derives `Env` from this default export. The application
// Worker is the one whose `Env` the code uses, so the type is that of
// `application` for every mode; the Worker of mode `service-assets` types its
// own environment in src/service-assets/routes.ts.
export default defineConfig(
  ({ mode }) =>
    (mode === 'service-assets'
      ? serviceAssets
      : application) as typeof application,
)
