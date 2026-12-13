// Secrets are not declared in cloudflare.config.ts, so `cf workers types`
// cannot generate them. Set secrets with `cf` or in .dev.vars for local
// development.
interface Env {
  BETTER_AUTH_SECRET?: string
  // Mail. With the three MAIL_* values below set, login codes go out through
  // Cloudflare Email Service; with MAIL_OUTBOX "on" they are written to the
  // mail_outbox table instead (local development and tests). With neither,
  // asking for a code answers 503.
  MAIL_API_TOKEN?: string
  MAIL_ACCOUNT_ID?: string
  MAIL_FROM?: string
  MAIL_OUTBOX?: string
  // Turnstile on the login page. Without the secret, the check passes.
  TURNSTILE_SITE_KEY?: string
  TURNSTILE_SECRET?: string
  // Limits on asking for login codes; see src/auth/login-policy.ts.
  LOGIN_CODE_LIMITS?: unknown
  // What a newly registered person may put up; see src/uploads/new-author-limits.ts.
  NEW_AUTHOR_LIMITS?: unknown
  // Budget, author window, and request caps for translation. Without this setting, translation is off.
  TRANSLATION_LIMITS?: unknown
  // Name of the AI Gateway that translation calls go through, so that the
  // gateway's spend limit applies. Unset: a direct call. Set but not a gateway
  // name: no call. See docs/dev/f50-auto-translation.md.
  TRANSLATION_AI_GATEWAY?: unknown
  // "on" answers every management request with 503. Toggle it with
  // `cf workers secrets update MAINTENANCE --worker slide --type secret_text`
  // and `cf workers secrets delete MAINTENANCE --worker slide`.
  MAINTENANCE?: string
  // "on" on a local start (PUBLIC_ORIGIN on localhost) reads Luma's feeds
  // from the local stand-in instead; see docs/dev/f33-luma-feeds.md. Never
  // set it in production.
  LUMA_FEED_MOCK?: string

  // Scope 4 (D-08): none of these has to exist. Without one, only the
  // feature behind it does nothing and the operator page says it is not set
  // up; everything else runs as before. Each is added to cloudflare.config.ts,
  // or set as a secret or var, by the work that owns it, which may rename it. A
  // binding added to cloudflare.config.ts is declared in
  // .cloudflare/types/index.d.ts by `cf workers types`; delete its line here
  // then, and keep treating it as possibly absent.
  //
  // Usage counts (work A). The dataset to write is the binding ANALYTICS,
  // declared in .cloudflare/types/index.d.ts since cloudflare.config.ts names
  // it; it is still read as possibly absent (src/metrics). A secret token and the
  // account id read it back through the SQL API.
  ANALYTICS_ACCOUNT_ID?: string
  ANALYTICS_READ_TOKEN?: string
  // Alerts (work M). The Discord webhook URL is a secret; the next-day mail
  // goes to this address, or to the contact address when it is unset.
  DISCORD_WEBHOOK_URL?: string
  ALERT_MAIL_TO?: string
  // When alerts are raised and how often they are told; see
  // src/alerts/thresholds.ts. Any of its names may be set; the rest default.
  ALERT_THRESHOLDS?: unknown
  // "on" lets anyone sign up; anything else keeps sign-up invite-only
  // (work R).
  OPEN_SIGNUP?: string
}
