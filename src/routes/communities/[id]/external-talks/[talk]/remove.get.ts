import { externalRemoveBody } from '../../../../../communities/external-talk-form-page'
import { privatePage } from '../../../../../site/private-page-routes'
import { langOf } from '../../../../../site/lang'
import { externalRemoveTitle } from '../../../../../communities/external-talk-page'
import {
  defineHandler,
  ExternalEnv,
  rowBack,
  path,
} from '../../../../../communities/external-talk-shared-routes'

export default defineHandler((c) => {
  const { communityId, talkId } = c.get('target')
  const lang = langOf(c)
  return privatePage(
    c,
    externalRemoveTitle(lang),
    externalRemoveBody(
      communityId,
      talkId,
      c.get('talk').title,
      rowBack(c),
      lang,
    ),
    200,
    'narrow',
  )
})
