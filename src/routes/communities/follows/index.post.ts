import { defineHandler } from '@/zero/server'
import { csrf } from 'hono/csrf'
import { formOnly } from '../../../site/form-only-middleware'
import { followCommunity } from '../../../communities/follow-store'
import { changeFollow, Change } from '../../../communities/follow-shared-routes'

export default defineHandler(formOnly, csrf(), (c) =>
  changeFollow(c, (database, pair) =>
    followCommunity(database, {
      ...pair,
      now: Math.floor(Date.now() / 1000),
    }),
  ),
)
