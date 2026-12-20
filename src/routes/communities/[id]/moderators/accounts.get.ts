import { z } from 'zod'
import { handleSchema } from '../../../../share/handle'
import { searchModeratorAccounts } from '../../../../communities/moderator-store'
import {
  defineHandler,
  ModeratorEnv,
  moderatorSchema,
} from '../../../../communities/moderator-shared-routes'

export default defineHandler({
  response: z.array(
    moderatorSchema.extend({ avatarUrl: z.string().nullable() }),
  ),
})(async (c) => {
  const query = handleSchema.safeParse(
    c.req.query('q')?.trim().replace(/^@/u, '').toLowerCase(),
  )
  return query.success
    ? await searchModeratorAccounts(c.env.DB, query.data)
    : []
})
