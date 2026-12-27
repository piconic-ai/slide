import { routeOf } from '@/zero/shared'
import { HELP_CATALOG } from '../help/default-catalog'
import { TEST_ORIGIN } from '../publication/test-support'
import { SETTINGS_PATHS } from './settings-list'

// The pages and answers the tests of F43 open to see that no address is in
// them. The list is the one the test of the GET routes reads (F43-AC9): a
// route that none of these reaches, and that is not a place an address may
// show (src/privacy/email-exposure.ts), fails it.

/** The settings show a person their own address on one page alone. */
const { account: _, ...settings } = SETTINGS_PATHS

/** Every page and public answer a signed-in author or a reader meets. */
export const PAGES = [
  '/',
  '/login',
  '/help',
  '/terms',
  '/privacy',
  '/contact',
  routeOf('GET /upload'),
  '/my/slides',
  '/my/slides/talk',
  '/my/slides/talk/article',
  routeOf('GET /my/activity'),
  routeOf('GET /my/activity', { query: { kind: 'notes' } }),
  routeOf('GET /api/activity/days', { query: { after: '2999-01-01' } }),
  '/notifications',
  routeOf('GET /settings'),
  ...Object.values(settings),
  '/@owner',
  '/@owner/cited',
  '/@owner/citing',
  '/@owner/following',
  '/@owner/followers',
  '/@owner/talk',
  '/@owner/talk/1',
  '/@bob',
  '/@bob/cited',
  '/@bob/reply',
  '/embed/@owner/talk',
  '/embed/external-talk/1',
  '/covers/external-talk/1',
  '/view?to=%2Fview%2Fslides.example%2Ftalk.html',
  '/view/slides.example/talk.html',
  `/oembed?url=${encodeURIComponent(`${TEST_ORIGIN}/@owner/talk`)}`,
  '/api/session',
  '/communities/1/moderators',
  '/communities/1/moderators/accounts?q=bob',
  '/api/public/slides',
  '/api/viewer-lists/owner/talk',
  '/api/sticky-notes/owner/talk',
  '/api/sticky-notes/external?key=https%3A%2F%2Fslides.example%2Ftalk.html',
  '/api/sticky-notes/slides',
  '/api/slides',
  '/avatars/722500',
  '/avatars/1234',
  routeOf('GET /.well-known/oauth-authorization-server'),
]

/** The pages the fourth scope added, and the exports of one slide. */
export const SCOPE4_PATHS = [
  '/privacy/external',
  '/help/bot',
  '/help?q=zzzz-no-such-word',
  ...HELP_CATALOG.map((entry) => entry.path),
  '/my/slides/talk/export/slide.json',
  '/my/slides/talk/export/article.md',
]

/** The rest of the pages that answer a GET, most of them with an error or a redirect. */
export const OTHER_PATHS = [
  '/robots.txt',
  '/goodbye',
  '/welcome',
  '/auth/owner',
  '/start',
  '/my/slides/new',
  '/my/communities',
  '/communities',
  '/communities/new',
  '/communities/1/logo',
  '/communities/1/external-talks/new',
  `/communities/1/external-talks/new/preview?url=${encodeURIComponent(TEST_ORIGIN + '/@owner/talk')}`,
  '/communities/1/external-talks/1/edit',
  '/communities/1/external-talks/1/remove',
  '/reports/new',
  '/reports/external/1',
  '/reports/authorship/example-document',
  '/mutes/new',
  '/my/sticky-notes/new?slide=%2F%40owner%2Ftalk',
  '/blocks/new',
  '/follows/new',
  '/events/1',
  '/link/connpass.com/event/1',
  '/link',
  '/covers/none.png',
  '/covers/en/none.jpg',
  '/covers/small/480/none.webp',
  '/covers/small/480/ja/none.webp',
  '/covers/small/480/external-talk/1',
  '/covers/ja/none.jpg',
  '/covers/none/none.png',
  '/uploads/none',
  '/api/uploads/none',
  '/api/uploads/none/content/none',
  '/api/slides/talk/deployments',
  '/api/slides/talk/publication',
  routeOf('GET /api/home/posters', { query: { at: '9999999999', key: '-' } }),
  '/account/export/picture',
  '/account/export/picture-small',
  '/_offline/evict',
  routeOf('GET /oauth/authorize'),
  routeOf('GET /.well-known/oauth-protected-resource'),
  routeOf('GET /.well-known/oauth-protected-resource/mcp'),
  '/__mock/luma/ics/get',
]

/** What the operator host answers, besides the invitations, which show addresses. */
export const OPERATOR_PAGES = [
  '/robots.txt',
  '/operations',
  '/metrics',
  '/metrics.csv',
  '/operator.css',
]
