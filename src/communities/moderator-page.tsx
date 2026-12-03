/** @jsxImportSource hono/jsx */
import type { Context } from 'hono'
import { html } from 'hono/html'
import { RequestContext } from 'hono/jsx-renderer'
import { ModeratorPanel } from '@/components/ModeratorPanel'
import type { Lang } from '../site/i18n'
import { communityActionPath } from './community'
import type { Moderator } from './moderator-store'
import { noticeSchema } from './moderator-text'

export function moderatorsPanel(
  communityId: number,
  moderators: readonly Moderator[],
  notice: string | undefined,
  lang: Lang,
  context: Context,
) {
  const parsed = noticeSchema.safeParse(notice)
  return html`${(
    <RequestContext.Provider value={context}>
      <ModeratorPanel
        action={communityActionPath(communityId, 'moderators')}
        initial={moderators}
        notice={parsed.data}
        lang={lang}
      />
    </RequestContext.Provider>
  )}`
}
