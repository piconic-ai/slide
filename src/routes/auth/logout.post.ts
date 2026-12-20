import { routeOf } from '@/zero/shared'
import { csrf } from 'hono/csrf'
import { defineHandler } from '@/zero/server'
import { endOwnerSession } from '../../auth/owner-session'
import { doneOrBack } from '../../site/form-response-routes'

export default defineHandler(csrf(), async (c) => {
  await endOwnerSession(c)
  return doneOrBack(c, routeOf('GET /'))
})
