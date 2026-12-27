import { defineHandler } from '@/zero/server'
import { z } from 'zod'
import { requireOwner } from '../../../auth/owner-middleware'
import { notePath } from '../../../sticky-notes/list'
import { listStickyNotesOfUser } from '../../../sticky-notes/list-store'

/** The slides that a reader has notes on: a list opens them where they stand then. */
export default defineHandler({
  response: z.strictObject({ slides: z.array(z.string()) }),
})(requireOwner, async (c) => {
  const notes = await listStickyNotesOfUser(
    c.env.DB,
    c.get('owner').userId,
    c.env.PUBLIC_ORIGIN ?? new URL(c.req.url).origin,
  )
  const slides = notes.flatMap(({ slide }) =>
    slide.kind === 'readable' ? [notePath(slide, null)] : [],
  )
  return { slides: [...new Set(slides)] }
})
