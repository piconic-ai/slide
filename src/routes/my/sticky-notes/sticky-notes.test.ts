import { drizzle } from 'drizzle-orm/d1'
import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'
import { getPlatformProxy } from '../../../test-platform'
import server from '../../../app/routes'
import {
  accounts,
  decks,
  deployments,
  profiles,
  stickyNotes,
  suspensions,
} from '../../../db/schema'
import { applyMigrations } from '../../../db/test-migrations'
import {
  INVITED_ID,
  OWNER_ID,
  seedPublic,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../../../publication/test-support'
import { addExternalTalk } from '../../../communities/external-talk-store'
import { seedCommunity } from '../../../communities/test-communities'
import { coloursOf } from '../../../decks/slide-colours'
import { createStickyNote } from '../../../sticky-notes/store'
import { landingOf } from '../../../auth/landing'
import { listStickyNotesOfUser } from '../../../sticky-notes/list-store'
import { NOTES_PATH } from '../../../sticky-notes/list'

const platform = await getPlatformProxy<Env>({ persist: false })
const env = testEnv(platform.env)
const db = drizzle(env.DB)
let cookie: string
beforeAll(async () => {
  await applyMigrations(env.DB)
  cookie = await signIn(env, 'reader')
  await signIn(env, 'live-author', { id: INVITED_ID })
})
beforeEach(async () => {
  await db.delete(stickyNotes)
})
afterAll(() => platform.dispose())
function request(path: string, init: RequestInit = {}) {
  return server.fetch(
    new Request(new URL('/my/sticky-notes' + path, TEST_ORIGIN), init),
    env,
  )
}
async function page(query = '', signedIn = true) {
  const res = await request(query, {
    headers: signedIn ? { Cookie: cookie } : {},
  })
  expect(res.status).toBe(signedIn ? 200 : 401)
  expect(res.headers.get('Cache-Control')).toMatch(/^private, no-store/)
  return res.text()
}
function note(
  deckId: string,
  id: string,
  userId = OWNER_ID,
  color: 'green' | 'red' = 'green',
  page: number | null = 3,
) {
  return createStickyNote(env.DB, {
    id,
    userId,
    deck: {
      deckId,
      slug: 'old-address',
      title: 'Snapshot title',
      authorHandle: 'snapshot-author',
    },
    input: { note: id + ' <b>memo</b>\nsecond line', page, color },
    now: 123,
  })
}
const readerNotes = () => listStickyNotesOfUser(env.DB, OWNER_ID, TEST_ORIGIN)

test('F48-AC8 F48-AC93: Given two readers, when listing one reader’s notes, then their notes show the public version, by the name of its author', async () => {
  const id = await seedPublic(
    env.DB,
    'illustrated',
    1,
    'Illustrated',
    INVITED_ID,
  )
  await note('illustrated', 'on-page')
  await note('illustrated', 'another-reader', INVITED_ID)
  const looks = async () =>
    (await readerNotes()).map(({ id, look }) => [id, look])
  const slide = {
    title: 'Illustrated',
    href: '/@live-author/illustrated',
    cover: { kind: 'deployment', id },
    colours: coloursOf('illustrated'),
    ownCover: false,
  }
  expect(await looks()).toEqual([
    [
      'on-page',
      {
        kind: 'open',
        deckId: 'illustrated',
        slide: expect.objectContaining({
          ...slide,
          under: { name: 'live-author', href: '/@live-author' },
        }),
      },
    ],
  ])
  await db
    .update(deployments)
    .set({ cover_path: 'my cover.png' })
    .where(eq(deployments.id, id))
  await db
    .update(decks)
    .set({ colours: 'matcha' })
    .where(eq(decks.id, 'illustrated'))
  await db
    .insert(profiles)
    .values({ user_id: INVITED_ID, name: 'Hanako' })
    .onConflictDoUpdate({ target: profiles.user_id, set: { name: 'Hanako' } })
  try {
    expect(await looks()).toMatchObject([
      [
        'on-page',
        {
          slide: {
            colours: 'matcha',
            ownCover: true,
            under: { name: 'Hanako' },
          },
        },
      ],
    ])
    // The words of a search find the name that the list shows.
    expect(await page('?q=hanako')).toContain('on-page')
  } finally {
    await db.delete(profiles).where(eq(profiles.user_id, INVITED_ID))
  }
})
test('F48-AC68: Given a listed note, when the list renders, then each note carries the title, page and URL that its copy text names', async () => {
  await seedPublic(env.DB, 'copyable', 1, 'Copyable')
  await note('copyable', 'copy-me')
  const html = await page()
  const attributes = [
    ...html.matchAll(/bf-s="StickyListNote_[^"]*"[^>]*?bf-p="([^"]*)"/g),
  ].map(([, value]) => JSON.parse(value.replaceAll('&quot;', '"')))
  const mine = attributes.find((props) => props.id === 'copy-me')
  // The browser builds "— Copyable 3 ページ URL" from these props; leaving any
  // out made "テキストをコピー" in the list fail with "コピーできませんでした".
  expect(mine).toMatchObject({
    title: 'Copyable',
    page: 3,
    url: expect.stringContaining('copyable'),
  })
})

test('F48-AC9 F48-AC10 F48-AC11 F48-AC53 F48-AC95 F48-AC96: Given notes from two readers, when opening or filtering the list, then only the signed-in owner sees their matching notes', async () => {
  await seedPublic(env.DB, 'live', 1, 'Current title', INVITED_ID)
  await note('live', 'private-first')
  await note('live', 'private-red', OWNER_ID, 'red', 4)
  await note('live', 'other-reader', INVITED_ID)
  const guest = await page('', false)
  expect(guest).toContain('ログイン')
  expect(guest).not.toContain('private-first')
  const html = await page('?color=green')
  expect(html).toContain('private-first &lt;b&gt;memo&lt;/b&gt;\nsecond line')
  expect(html).toContain('role="menuitem" href="/@live-author/live/3"')
  expect(html).toMatch(
    /<a\b[^>]* href="\/@live-author\/live"[^>]* aria-label="Current title"/,
  )
  expect(html).toContain('aria-label="メモ・題名・作者で探す"')
  expect(html).toContain('aria-label="並び: スライドごと"')
  expect(html).toMatch(
    /class="note-chip" data-color="green"[^>]+aria-current="true"/,
  )
  expect(html).not.toMatch(/>\d+ (枚|ページ)/)
  expect(await page('?color=navy')).toContain('この色の付箋はありません')
  expect(html).not.toContain('private-red')
  expect(html).not.toContain('other-reader')
  expect(html).not.toContain('/remove')
  expect(await page('?color=unknown')).toContain('private-red')
})
test('F48-AC28 F48-AC29 F48-AC30: Given a private deck, when hidden then republished, then its note loses identifying text and regains its live link', async () => {
  const id = await seedPublic(
    env.DB,
    'restored',
    1,
    'Restored title',
    INVITED_ID,
  )
  await note('restored', 'surviving')
  const deck = eq(decks.id, 'restored')
  await db.update(decks).set({ public_deployment_id: null }).where(deck)
  const gone = await page()
  for (const text of [
    'Snapshot title',
    '@snapshot-author',
    '読めなくなりました',
    'surviving',
    '削除',
  ])
    expect(gone).toContain(text)
  expect(gone).not.toContain('/@live-author/restored')
  await db
    .update(decks)
    .set({ hidden_at: 1, hidden_by: 'operator', hidden_reason: 'test' })
    .where(deck)
  const hidden = await page()
  for (const text of [
    'Snapshot title',
    'snapshot-author',
    'old-address',
    'live-author',
    'Restored title',
    'restored',
  ])
    expect(hidden).not.toContain(text)
  expect(hidden).toContain('読めなくなりました')
  expect(hidden).toContain('surviving')
  expect(hidden).toContain('/remove')
  const filtered = await page('?arrange=color&q=surviving&color=green')
  expect(filtered).toContain(
    '/surviving/remove?arrange=color&amp;q=surviving&amp;color=green',
  )
  await db
    .update(decks)
    .set({
      hidden_at: null,
      hidden_by: null,
      hidden_reason: null,
      public_deployment_id: id,
    })
    .where(deck)
  const restored = await page()
  expect(restored).toContain('href="/@live-author/restored/3"')
  expect(restored).toContain('Restored title')
  expect(restored).toContain('surviving')
})
test('F48-AC28: Given deleted slides and a withdrawn author, when listed, then each note keeps its snapshot without a link', async () => {
  const authorId = '802'
  await signIn(env, 'departing', { id: authorId })
  await seedPublic(env.DB, 'withdrawn', 1, 'Withdrawn', authorId)
  await seedPublic(env.DB, 'deleted', 1, 'Deleted', INVITED_ID)
  await note('withdrawn', 'withdrawn-note')
  await note('deleted', 'deleted-note')
  await db.delete(accounts).where(eq(accounts.user_id, authorId))
  await db
    .update(decks)
    .set({ deleted_at: 1, public_deployment_id: null })
    .where(eq(decks.id, 'deleted'))
  const html = await page()
  expect(html.match(/読めなくなりました/g)).toHaveLength(2)
  for (const id of ['withdrawn-note', 'deleted-note'])
    expect(html).toContain('/' + id + '/remove')
  expect(html).not.toContain('/@departing/withdrawn')
  expect(html).not.toContain('/@live-author/deleted')
})
test('F48-AC28: Given unavailable notes, when deleting one, then only a same-origin form removes the caller’s own row and keeps the filter', async () => {
  await note('missing', 'mine')
  await note('missing', 'theirs', INVITED_ID)
  function remove(
    id: string,
    origin = TEST_ORIGIN,
    type = 'application/x-www-form-urlencoded',
  ) {
    return request('/' + id + '/remove?color=green', {
      method: 'POST',
      headers: { Cookie: cookie, Origin: origin, 'Content-Type': type },
      body: '',
    })
  }
  expect((await remove('mine', 'https://other.example')).status).toBe(403)
  expect((await remove('mine', TEST_ORIGIN, 'application/json')).status).toBe(
    415,
  )
  expect(await page()).toContain('mine')
  for (const id of ['theirs', 'absent', 'mine']) {
    const res = await remove(id)
    expect(res.status).toBe(303)
    expect(res.headers.get('Location')).toBe('/my/sticky-notes?color=green')
  }
  expect(await db.select({ id: stickyNotes.id }).from(stickyNotes)).toEqual([
    { id: 'theirs' },
  ])
  const empty = await page()
  expect(empty).toContain('付箋はまだありません。')
  expect(empty).toMatch(/<a\b[^>]* href="\/"[^>]*>スライド一覧へ<\/a>/)
})

async function externalNote() {
  await db.insert(stickyNotes).values({
    id: 'external',
    user_id: OWNER_ID,
    target_kind: 'external',
    external_url: 'https://slides.example/talk',
    note: 'External memo',
    color: 'red',
    slide_title: 'External title',
    author_handle: 'external-author',
    created_at: 1,
    updated_at: 1,
  })
}

test('F48-AC10/AC15: Given only an external note, when opening the list in English, then it is listed with its source and no page', async () => {
  await externalNote()
  const html = await page('?lang=en')
  expect(html).toMatch(/<h1[^>]*>.*?Notes.*?<\/h1>/)
  expect(html).not.toContain('You have no notes yet.')
  expect(html).toContain('External memo')
  expect(html).toContain('External title')
  expect(html).not.toContain('@external-author')
})

test('F48-AC28: Given an unavailable note without a memo, when listed, then its remove button names the empty memo', async () => {
  await note('missing', 'empty-memo')
  await db
    .update(stickyNotes)
    .set({ note: '' })
    .where(eq(stickyNotes.id, 'empty-memo'))
  const html = await page()
  expect(html).toContain('>メモなし<')
  expect(html).toContain('aria-label="削除: メモなし"')
})

test('F48-AC28: Given a signed-out request, when posting a deletion, then it is refused and the note stays', async () => {
  await note('missing', 'mine')
  const res = await request('/mine/remove', {
    method: 'POST',
    headers: {
      Origin: TEST_ORIGIN,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: '',
  })
  expect(res.status).toBe(401)
  expect(await db.select({ id: stickyNotes.id }).from(stickyNotes)).toEqual([
    { id: 'mine' },
  ])
})

test('F48-AC28 F48-AC29: Given an author who is suspended, when the slide is also hidden, then the hidden state wins and shows no snapshot', async () => {
  await seedPublic(env.DB, 'suspended', 1, 'Suspended title', INVITED_ID)
  await note('suspended', 'suspended-memo')
  await db.insert(suspensions).values({
    user_id: INVITED_ID,
    reason: 'test',
    suspended_at: 1,
    suspended_by: 'operator',
  })
  expect((await readerNotes()).map((row) => row.look)).toEqual([
    { kind: 'closed' },
  ])
  const gone = await page()
  expect(gone).toContain('Snapshot title')
  expect(gone).toContain('suspended-memo')
  expect(gone).not.toContain('/@live-author/suspended')
  await db
    .update(decks)
    .set({ hidden_at: 1, hidden_by: 'operator', hidden_reason: 'test' })
    .where(eq(decks.id, 'suspended'))
  expect((await readerNotes()).map((row) => row.look)).toEqual([
    { kind: 'closed' },
  ])
  const hidden = await page()
  expect(hidden).not.toContain('Snapshot title')
  expect(hidden).not.toContain('snapshot-author')
  expect(hidden).toContain('suspended-memo')
  await db.delete(suspensions).where(eq(suspensions.user_id, INVITED_ID))
})

test('F48-AC9: Given a signed-out reader on Notes, when they follow the sign-in link, then sign-in returns them to their list', async () => {
  const html = await page('', false)
  const href = html.match(/href="(\/login\?to=[^"]+)"/)?.[1]
  expect(href).toBeDefined()
  const to = new URL(
    href!.replaceAll('&amp;', '&'),
    TEST_ORIGIN,
  ).searchParams.get('to')
  expect(landingOf(to ?? undefined)).toBe(NOTES_PATH)
})

test('F48-AC52 F48-AC56 F48-AC97: Given filtered notes, when arranging the list, then headings and links preserve the selected query', async () => {
  await seedPublic(env.DB, 'arranged', 1, 'Slide title', INVITED_ID)
  await note('arranged', 'matching')
  await note('arranged', 'different', OWNER_ID, 'green', 4)
  for (const arrange of ['newest', 'oldest', 'color']) {
    const html = await page('?arrange=' + arrange + '&q=matching&color=green')
    expect(html).toContain('matching &lt;b&gt;memo')
    expect(html).not.toContain('different &lt;b&gt;memo')
    // No slide is named where the notes are not told apart by it.
    expect(html).not.toContain('aria-label="Slide title"')
    expect(html).toContain('role="menuitem" href="/@live-author/arranged/3"')
    expect(html).toMatch(
      arrange === 'color'
        ? /<h2 class="note-head note-common" data-color="green">緑<\/h2>/
        : /<h2 class="note-head note-common">1970年1月1日<\/h2>/,
    )
    expect(html).toContain(
      '?arrange=' + arrange + '&amp;q=matching&amp;color=red',
    )
  }
  expect(await page('?q=計測')).toContain('「計測」を含む付箋はありません')
})

test('F48-AC28: Given an old deck note with an empty snapshot author, when it is listed, then no handle stands under its title', async () => {
  await note('missing', 'anonymous')
  await db
    .update(stickyNotes)
    .set({ author_handle: '' })
    .where(eq(stickyNotes.id, 'anonymous'))
  const html = await page()
  expect(html).toContain('Snapshot title')
  expect(html).not.toContain('class="note-by"')
})

test('F48-AC93: Given an external note When its cover is listed or filtered out Then img-src permits https: only while the cover is visible', async () => {
  async function imageSources(query = '') {
    const res = await request(query, { headers: { Cookie: cookie } })
    expect(res.status).toBe(200)
    const sources = res.headers
      .get('Content-Security-Policy')
      ?.split(';')
      .map((part) => part.trim().split(/\s+/))
      .find(([name]) => name === 'img-src')
    expect(sources).toBeDefined()
    return sources!
  }

  expect(await imageSources()).not.toContain('https:')
  await seedCommunity(env.DB, {
    id: 1,
    handle: 'conf',
    links: ['https://events.openwebconf.org/'],
  })
  const listing = await addExternalTalk(env.DB, {
    communityId: 1,
    addedBy: OWNER_ID,
    now: 20,
    meetingUrl: 'https://events.openwebconf.org/day',
    url: 'https://slides.example/talk',
    title: 'External title',
    presenter: 'Guest speaker',
    playerUrl: null,
  })
  expect(listing.kind).toBe('added')
  await externalNote()
  expect(await imageSources()).toContain('https:')
  expect(await imageSources('?color=green')).not.toContain('https:')
  expect(await imageSources('?q=absent')).not.toContain('https:')
  expect(await imageSources('?arrange=newest')).not.toContain('https:')
})
