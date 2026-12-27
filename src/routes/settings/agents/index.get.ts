import { defineHandler } from '@/zero/server'
import { listConnections } from '../../../mcp/connections-store'
import { mcpResource } from '../../../mcp/oauth-metadata'
import { settingsAgentFrame } from '../../../site/settings-agent-frame'
import { settingsPage } from '../../../site/settings-shared-routes'

export default defineHandler((c) =>
  settingsPage(c, 'agents', async (owner, lang) =>
    settingsAgentFrame(lang, {
      mcpUrl: mcpResource(c.env.PUBLIC_ORIGIN),
      connections: await listConnections(
        c.env.DB,
        owner.userId,
        Math.floor(Date.now() / 1000),
      ),
    }),
  ),
)
