import { defineHandler } from '@/zero/server'
import { csrf } from 'hono/csrf'
import { readEditForm } from '../../../communities/edit-form'
import { markTaken, type FormBody } from '../../../communities/new-form'
import {
  replaceCommunityLinks,
  updateCommunity,
} from '../../../communities/store'
import { readNewCalendarsSoon, waitUntilOf } from '../../../feeds/reader-routes'
import {
  communityPathSchema,
  adminRequest,
  communityIdOf,
  notFound,
  editPage,
  backToEdit,
} from '../../../communities/edit-shared-routes'

/**
 * Saves what an admin changed (F30-AC102): the name, the
 * description, the other links and the links. A link another community holds is not taken,
 * and nothing is saved.
 */
export default defineHandler({ param: communityPathSchema })(
  csrf(),
  async (c, { param }) => {
    const asked = await adminRequest(c, communityIdOf(param.id))
    if (!asked) return notFound(c)
    const { community } = asked
    const viewer = asked.owner.userId
    const read = readEditForm(
      (await c.req.parseBody({ all: true })) as FormBody,
    )
    if (read.kind === 'edited')
      return editPage(c, {
        community,
        viewer,
        form: read.form,
        notice: null,
        open: 'gathering',
      })
    if (read.kind === 'refused')
      return editPage(
        c,
        { community, viewer, form: read.form, notice: null },
        400,
      )
    const at = Math.floor(Date.now() / 1000)
    const links = await replaceCommunityLinks(c.env.DB, {
      communityId: community.id,
      links: read.links,
      now: at,
    })
    if (links.kind === 'links')
      return editPage(
        c,
        {
          community,
          viewer,
          form: {
            ...read.form,
            links: markTaken(read.form.links, links.conflicts),
          },
          notice: null,
        },
        409,
      )
    await updateCommunity(c.env.DB, {
      communityId: community.id,
      name: read.name,
      description: read.description,
      sites: read.sites,
    })
    await readNewCalendarsSoon(c.env, waitUntilOf(c), community.id, at)
    return c.redirect(backToEdit(community, 'saved'), 303)
  },
)
