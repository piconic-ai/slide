import type { Handle } from './handle'

/** How a handle is spelled: lowercase letters, digits and hyphens. */
export const HANDLE_NAME = /^[a-z0-9][a-z0-9-]{0,38}$/

/**
 * Whether a string is a handle. It is here and not beside `handleSchema`, so
 * that a page can ask it without loading zod.
 */
export const isHandle = (value: string): value is Handle =>
  HANDLE_NAME.test(value)
