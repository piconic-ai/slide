import { FRAME_SESSION_SECONDS } from '../preview/lifetime'

export const FRAME_SESSION_MS = FRAME_SESSION_SECONDS * 1000
// Get a new ticket on return before the five-minute session runs out.
const RENEW_AFTER_MS = FRAME_SESSION_MS - 60_000

export function shouldRenewPreview(elapsedMs: number) {
  return elapsedMs > RENEW_AFTER_MS
}
