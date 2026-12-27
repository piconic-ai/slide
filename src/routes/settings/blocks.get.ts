import { defineHandler } from '@/zero/server'
import { listBlocked } from '../../blocks/store'
import { listMuted } from '../../mutes/store'
import { peopleSettings } from '../../site/settings-pages'
import { settingsPage } from '../../site/settings-shared-routes'

export default defineHandler((c) =>
  settingsPage(c, 'blocks', async (owner, lang) => {
    const [blocked, muted] = await Promise.all([
      listBlocked(c.env.DB, owner.userId),
      listMuted(c.env.DB, owner.userId),
    ])
    return peopleSettings(blocked, muted, lang)
  }),
)
