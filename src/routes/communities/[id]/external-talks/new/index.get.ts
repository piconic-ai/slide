import { externalAddBody } from '../../../../../communities/external-talk-form-page'
import { privatePage } from '../../../../../site/private-page-routes'
import { langOf } from '../../../../../site/lang'
import { externalAddTitle } from '../../../../../communities/external-talk-page'
import {
  defineHandler,
  ExternalEnv,
  addReturnPath,
  path,
} from '../../../../../communities/external-talk-shared-routes'

export default defineHandler((c) => {
  const fields = {
    meetingUrl: c.req.query('meetingUrl') ?? '',
    url: '',
    title: '',
    presenter: '',
  }
  const lang = langOf(c)
  return privatePage(
    c,
    externalAddTitle(lang),
    externalAddBody(
      c.get('editor').community.id,
      fields,
      c.req.query('added') === '1' ? 'saved' : null,
      lang,
      c.req.query('from') === 'gathered' ? fields.meetingUrl : '',
      addReturnPath(c),
    ),
    200,
    'narrow',
  )
})
