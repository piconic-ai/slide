import { defineHandler } from '@/zero/server'
import { GOODBYE_PAGE_POLICY, goodbyePage } from '../site/goodbye-page'

export const early = true

// The page after leaving the service; it reads nothing and changes nothing.
export default defineHandler(async (c) =>
  c.html(await goodbyePage(c), 200, {
    'Content-Security-Policy': GOODBYE_PAGE_POLICY,
  }),
)
