import { html } from 'hono/html'

/**
 * The attributes that make a link ask the reader to check its address before
 * it is followed (F27-AC53, F26-AC97). the page confirms them; without
 * scripts the link is followed as it is.
 */
export const LINK_CHECK_ATTRIBUTES = 'data-link-check aria-haspopup="dialog"'

/** The same attributes, for markup written with `html`. */
export const linkCheckTrigger = () =>
  html`data-link-check aria-haspopup="dialog"`
