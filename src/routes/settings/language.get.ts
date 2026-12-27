import { defineHandler } from '@/zero/server'
import { languageSettings } from '../../site/settings-pages'
import { settingsPage } from '../../site/settings-shared-routes'
import { readTranslationAllowed } from '../../translations/author-setting-store'

export default defineHandler((c) =>
  settingsPage(c, 'language', async (owner, lang) =>
    languageSettings(
      await readTranslationAllowed(c.env.DB, owner.userId),
      lang,
      new URL(c.req.url),
    ),
  ),
)
