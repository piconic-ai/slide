import { z } from 'zod'
import { listCommunityModerators } from '../../../../communities/moderator-store'
import {
  defineHandler,
  ModeratorEnv,
  moderatorSchema,
} from '../../../../communities/moderator-shared-routes'

export default defineHandler({ response: z.array(moderatorSchema).readonly() })(
  (c) => listCommunityModerators(c.env.DB, c.get('admin').community.id),
)
