/** @jsxImportSource hono/jsx */
import { defineArticle } from '../../article'

export default defineArticle({
  order: 30,
  form: 'reference',
  related: ['agent/connect'],
  ja: {
    title: 'AI エージェントの接続を取り消す',
    lead: () => (
      <>
        「設定」の「AI
        エージェント」を開き、「接続済みのエージェント」で、取り消したいエージェントの「接続を取り消す」を押します。
      </>
    ),
    body: () => (
      <p>
        取り消したエージェントの次の要求は、断られます。途中だった受け取りも終わります。
      </p>
    ),
  },
  en: {
    title: 'Revoke an AI agent’s connection',
    lead: () => (
      <>
        In “Settings”, open “AI agents” and, under “Connected agents”, press
        “Disconnect” for the agent.
      </>
    ),
    body: () => (
      <p>Its next request is refused, and its unfinished uploads end.</p>
    ),
  },
})
