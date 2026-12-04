/**
 * What the shared header needs from a page's policy: its script, the request
 * that asks who is signed in, and the author's picture, which the service serves.
 */
export const SHELL_SOURCES = `script-src 'self'; connect-src 'self'; img-src 'self'`

/** A page of service markup only: the shared frame and nothing else. */
export const PLAIN_PAGE_POLICY = `default-src 'none'; ${SHELL_SOURCES}; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`

/** A plain service document whose styles come from the fixed same-origin asset. */
export const SERVICE_PAGE_POLICY = PLAIN_PAGE_POLICY.replace(
  "style-src 'unsafe-inline'",
  "style-src 'self'",
)

/** How wide a page's main column is; see DESIGN.md, "幅". */
export type PageWidth = 'wide' | 'reading' | 'narrow'
