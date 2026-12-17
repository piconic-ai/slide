export const DEV_VAR_NAMES = [
  'PUBLIC_ORIGIN',
  'CONTENT_ORIGIN',
  'BETTER_AUTH_SECRET',
  'MAIL_OUTBOX',
  'LUMA_FEED_MOCK',
  'MAINTENANCE',
  'OPEN_SIGNUP',
  'DISCORD_WEBHOOK_URL',
  'TRANSLATION_STREAM',
  'TRANSLATED_COVER_SHOTS',
]

/** @param {Record<string, string | undefined>} env */
export function devVars(env) {
  /** @type {Record<string, string>} */
  const vars = {}
  for (const name of DEV_VAR_NAMES) {
    const key = 'SLIDE_DEV_' + name
    const value = env[key]
    if (!value?.trim()) continue
    if (name === 'PUBLIC_ORIGIN' || name === 'CONTENT_ORIGIN') {
      const url = URL.parse(value)
      if (
        !url ||
        !['http:', 'https:'].includes(url.protocol) ||
        url.origin !== value
      ) {
        throw new Error(key + ' must be an http(s) origin without a path')
      }
    }
    vars[name] = value
  }
  return vars
}

export function persistStateOf(env) {
  const path = env.SLIDE_PERSIST_TO
  return typeof path === 'string' && path.trim() ? { path } : true
}
