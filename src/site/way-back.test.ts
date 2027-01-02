import { expect, test } from 'vitest'
import { refusalBody } from '../articles/edit-page'
import { accountMismatchBody } from '../decks/account-forms'
import { deletionMismatchBody } from '../decks/deck-page'
import { exportRefusalBody } from '../exports/export-pages'

const EDIT = '/my/slides/talk'

test.each([
  ['an article', refusalBody('talk', 'stale', 'ja'), EDIT, 'スライドの編集'],
  ['an article', refusalBody('talk', 'empty', 'en'), EDIT, 'Edit slide'],
  ['a deletion', deletionMismatchBody('talk', 'ja'), EDIT, 'スライドの編集'],
  ['a deletion', deletionMismatchBody('talk', 'en'), EDIT, 'Edit slide'],
  ['leaving', accountMismatchBody('ja'), '/settings/account', '設定'],
  ['leaving', accountMismatchBody('en'), '/settings/account', 'Settings'],
  ['an export', exportRefusalBody('ja', 'busy', EDIT), EDIT, 'スライドの編集'],
  ['an export', exportRefusalBody('en', 'busy', EDIT), EDIT, 'Edit slide'],
])(
  'F03-AC298: Given %s is refused, When its page is drawn, Then the way back names the page that it leads to',
  async (_what, page, href, name) => {
    expect(String(await page)).toContain(
      `<a class="back-link" href="${href}">${name}</a>`,
    )
  },
)
