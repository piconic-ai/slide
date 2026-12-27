import { defineHandler } from '@/zero/server'
import { notificationPreferences } from '../../notifications/preference-page'
import { readOptOuts } from '../../notifications/store'
import { settingsPage } from '../../site/settings-shared-routes'

export default defineHandler((c) =>
  settingsPage(c, 'notifications', async (owner, lang) =>
    notificationPreferences(await readOptOuts(c.env.DB, owner.userId), lang),
  ),
)
