import { drizzle } from 'drizzle-orm/d1'
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import { getPlatformProxy } from 'wrangler'
import server from '../app/routes'
import {
  addExternalTalk,
  removeExternalTalk,
} from '../communities/external-talk-store'
import { seedCommunity } from '../communities/test-communities'
import {
  externalTalkReports,
  accounts,
  externalTalks,
  communityLinks,
} from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import { deckIdSchema } from '../decks/deck-id'
import {
  OWNER_ID,
  resetTables,
  signIn,
  TEST_ORIGIN,
  seedDeck,
  testEnv,
} from '../publication/test-support'
import { saveReport } from '../reports/store'
import { ACCESS_TOKEN_HEADER } from './access'
import { accessTeam, AUDIENCE, OPERATOR_ORIGIN, TEAM } from './test-support'

const team = await accessTeam()
vi.mock('./access-client', () => ({ accessKeys: () => team.keys }))

const platform = await getPlatformProxy<Env>({ persist: false })
const database = platform.env.DB
const env = {
  ...testEnv(platform.env),
  CONTENT_ORIGIN: 'https://content.example',
  OPERATOR_ORIGIN,
  ACCESS_TEAM_DOMAIN: TEAM,
  ACCESS_AUD: AUDIENCE,
} as unknown as Env

beforeAll(() => applyMigrations(database))
beforeEach(async () => {
  await resetTables(database)
  await drizzle(database)
    .insert(accounts)
    .values([
      { user_id: OWNER_ID, handle: 'owner', created_at: 1 },
      { user_id: 'reader-id-one', handle: 'reader-handle-one', created_at: 1 },
      { user_id: 'reader-id-two', handle: 'reader-handle-two', created_at: 1 },
    ])
  await seedDeck(database, 'a-older')
  await seedDeck(database, 'z-newer')
})
afterAll(() => platform.dispose())

const open = (token?: string, path = '/') =>
  server.fetch(
    new Request(`${OPERATOR_ORIGIN}${path}`, {
      headers: token ? { [ACCESS_TOKEN_HEADER]: token } : {},
    }),
    env,
  )

async function seedReports() {
  await saveReport(database, {
    deckId: deckIdSchema.parse('a-older'),
    deploymentId: 'version-one',
    sharePath: '/@owner/a-older',
    reason: 'other',
    note: '確認をお願いします。',
    reporterUserId: 'reader-id-one',
    now: 100,
  })
  await saveReport(database, {
    deckId: deckIdSchema.parse('z-newer'),
    deploymentId: 'version-two',
    sharePath: '/@owner/z-newer',
    reason: 'nuisance',
    note: '',
    reporterUserId: 'reader-id-one',
    now: 200,
  })
  await saveReport(database, {
    deckId: deckIdSchema.parse('z-newer'),
    deploymentId: 'version-two',
    sharePath: '/@owner/z-newer/3',
    reason: 'rights',
    note: '<script>alert(1)</script>',
    reporterUserId: 'reader-id-two',
    now: 300,
  })
}

test('F17-AC17: Given reports and a valid Access token, When the operator opens home, Then decks, counts, labels, notes and times appear newest first without reporter identities', async () => {
  await seedReports()

  const response = await open(await team.sign())
  const page = await response.text()

  expect(response.status).toBe(200)
  expect(page).toContain('通報されたスライド（2 件）')
  expect(page).toMatch(
    /@owner\/z-newer<\/code><\/td>\s*<td><span class="cell-label">人数<\/span>2<\/td>/,
  )
  expect(page).toMatch(
    /@owner\/a-older<\/code><\/td>\s*<td><span class="cell-label">人数<\/span>1<\/td>/,
  )
  expect(page.indexOf('@owner/z-newer')).toBeLessThan(
    page.indexOf('@owner/a-older'),
  )
  expect(page).toContain('迷惑行為')
  expect(page).toContain('権利侵害')
  expect(page).toContain('その他')
  expect(page).toContain('確認をお願いします。')
  expect(page).toContain('&lt;script&gt;alert(1)&lt;/script&gt;')
  expect(page).not.toContain('<script>alert(1)</script>')
  expect(page.indexOf('権利侵害')).toBeLessThan(page.indexOf('迷惑行為'))
  expect(page).toContain('1970-01-01T00:03:20.000Z')
  expect(page.match(/1970-01-01T00:05:00\.000Z/g)).toHaveLength(2)
  expect(page.match(/1970-01-01T00:01:40\.000Z/g)).toHaveLength(2)
  expect(page.indexOf('通報されたスライド')).toBeLessThan(
    page.indexOf('非表示にしているスライド'),
  )
  for (const secret of [
    'reader-id-one',
    'reader-id-two',
    'reader-handle-one',
    'reader-handle-two',
    'reporter_user_id',
    'reporterUserId',
  ])
    expect(page).not.toContain(secret)
})

test('F17-AC17: Given no reports and a valid Access token, When the operator opens home, Then the empty message appears', async () => {
  const response = await open(await team.sign())
  const page = await response.text()

  expect(response.status).toBe(200)
  expect(page).toContain('通報されたスライド（0 件）')
  expect(page).toContain('通報されたスライドはありません。')
})

test('F17-AC17: Given stored reports and no valid Access token, When home is requested, Then it answers exactly like a missing page', async () => {
  await seedReports()
  const missing = await open(await team.sign(), '/no-such-page')
  const missingBody = await missing.text()
  expect(missing.status).toBe(404)

  for (const token of [
    undefined,
    'x.y.z',
    await team.sign({}, { expiresAt: 1 }),
  ]) {
    const response = await open(token)
    expect(response.status).toBe(missing.status)
    expect(await response.text()).toBe(missingBody)
  }
})

test('F46-AC19: Given a visible external slide, When a reader selects a reason, Then the operator receives one updated report until the row is removed', async () => {
  const db = drizzle(database)
  const cookie = await signIn(env, 'report-reader', { id: 'report-reader-id' })
  const meetingUrl = 'https://team.connpass.com/event/123/'
  const url = 'https://slides.example/talk'
  await seedCommunity(database, {
    id: 1,
    handle: 'team',
    links: ['https://team.connpass.com/'],
  })
  const talk = await addExternalTalk(database, {
    communityId: 1,
    meetingUrl,
    url,
    title: '<Talk>',
    presenter: '',
    playerUrl: null,
    addedBy: OWNER_ID,
    now: 1,
  })
  if (talk.kind !== 'added') throw Error(talk.kind)
  const path = '/reports/external/' + talk.id
  const get = (path: string, reader = cookie) =>
    server.fetch(
      new Request(TEST_ORIGIN + path, { headers: { Cookie: reader } }),
      env,
    )
  const submit = (
    reason: string,
    note: string,
    reader = cookie,
    origin = TEST_ORIGIN,
  ) =>
    server.fetch(
      new Request(TEST_ORIGIN + path, {
        method: 'POST',
        headers: { Cookie: reader, Origin: origin },
        body: new URLSearchParams({ reason, note }),
      }),
      env,
    )
  for (const page of ['/@team', '/link/connpass.com/event/123']) {
    expect(await (await get(page)).text()).toContain(`href="${path}"`)
  }
  expect((await get(path, '')).status).toBe(401)
  expect((await submit('rights', '', '')).status).toBe(401)
  expect(
    (await submit('rights', '', cookie, 'https://wrong.example')).status,
  ).toBe(403)
  const form = await (await get(path)).text()
  expect(form).toContain('&lt;Talk&gt;')
  expect(form).toContain('value="rights"')
  expect(form).not.toContain('<iframe')
  expect((await submit('other', '')).status).toBe(400)
  expect((await submit('rights', 'first report')).status).toBe(303)
  const response = await submit('other', '<update>')
  expect(response.status).toBe(303)
  expect(response.headers.get('location')).toBe(path + '?result=received')
  expect(await (await get(path + '?result=received')).text()).toContain(
    '通報を受け付けました。',
  )
  const second = await signIn(env, 'second-reader', { id: 'second-reader-id' })
  expect((await submit('rights', 'second report', second)).status).toBe(303)
  await db.delete(communityLinks)
  expect((await submit('nuisance', 'stale')).status).toBe(404)
  const home = await (await open(await team.sign())).text()
  const report =
    home.split('通報されたスライド（')[1]?.split('</table>')[0] ?? ''
  expect(report).toContain(`外部のスライド #${talk.id}`)
  expect(report).toContain('&lt;Talk&gt;')
  expect(report).toContain(url)
  expect(report).toContain('その他')
  expect(report).toContain('権利侵害')
  expect(report).toMatch(/人数<\/span>2<\/td>/u)
  expect(report).not.toContain('second-reader')
  expect(report).toContain('&lt;update&gt;')
  expect(report).not.toContain('first report')
  expect(report).not.toContain('report-reader')
  expect(
    await removeExternalTalk(database, {
      communityId: 1,
      talkId: talk.id,
      userId: OWNER_ID,
    }),
  ).toBe(true)
  expect(await db.select().from(externalTalks)).toHaveLength(0)
  expect(await db.select().from(externalTalkReports)).toHaveLength(0)
  expect(await (await open(await team.sign())).text()).not.toContain(
    '&lt;update&gt;',
  )
})
