export const OWNER_COOKIE = '__Host-slide_owner'
/** A sign-in ends after 30 days without use (F28-AC128). */
export const OWNER_SESSION_SECONDS = 30 * 24 * 60 * 60
/** Using the service moves the end forward, at most once a day. */
export const OWNER_SESSION_RENEW_SECONDS = 24 * 60 * 60
