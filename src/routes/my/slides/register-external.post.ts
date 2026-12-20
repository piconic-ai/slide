import { routeOf } from '@/zero/shared'
import { registerSource } from '../../../external-slides/registration-api'
import { registrationNoticePath } from '../../../external-slides/notice'
import { readSuspension } from '../../../publication/suspension-store'
import { csrf } from 'hono/csrf'
import { defineHandler } from '@/zero/server'
import { requireOwner } from '../../../auth/owner-middleware'

export default defineHandler(csrf(), requireOwner, async (c) => {
  const owner = c.get('owner').userId
  if (await readSuspension(c.env.DB, owner))
    return c.redirect(
      routeOf('GET /my/slides', { query: { registration: 'not_allowed' } }),
      303,
    )
  const form = await c.req.parseBody()
  const result = await registerSource(
    c.env,
    owner,
    typeof form.url === 'string' ? form.url : '',
  )
  if (result.kind === 'created' || result.kind === 'existing')
    return c.redirect(
      routeOf('GET /my/slides/:deck', { params: { deck: result.slug } }),
      303,
    )
  // A claimant who already issued a code is not checked here: the notice
  // leads them back to their dispute (F47-AC59).
  return c.redirect(registrationNoticePath(result), 303)
})
