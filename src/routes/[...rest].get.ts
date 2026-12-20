import { createFactory } from 'hono/factory'
import { answerShare, type ShareEnv } from '../share/answer-shared-routes'
import { isSharePath } from '../share/path'

// answerShare sets framedBySelf for the site headers middleware, so this
// handler has the same variables.
const { defineHandler } = createFactory<ShareEnv>()

// The last route of the table, because a wildcard ranks after every other
// path: a path that is not a share path has no later route to go to, so it is
// the app's not-found answer.
export default defineHandler((c) =>
  isSharePath(new URL(c.req.url).pathname) ? answerShare(c) : c.notFound(),
)
