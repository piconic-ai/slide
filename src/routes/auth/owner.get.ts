import { HTTPException } from 'hono/http-exception'
import { z } from 'zod'
import { defineHandler } from '@/zero/server'
import { currentOwner } from '../../auth/owner-middleware'

export default defineHandler({
  response: z.strictObject({ userId: z.string(), login: z.string() }),
})(async (c) => {
  const owner = await currentOwner(c)
  if (!owner)
    throw new HTTPException(401, {
      res: c.json({ error: 'Not signed in' }, 401),
    })
  return owner
})
