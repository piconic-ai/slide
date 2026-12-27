import { DomUtils, parseDocument } from 'htmlparser2'
import { expect, test } from 'vitest'
import { handleSchema } from '../share/handle'
import { withoutBfMarks } from '../site/test-bf-marks'
import { japaneseOutside } from '../site/test-japanese'
import { peopleListBody } from './people-pages'
import type { PeopleReader } from './people'
import type { Person } from './store'

const alice = handleSchema.parse('alice')
const person = (handle: string, rest: Partial<Person> = {}): Person => ({
  userId: handle,
  handle: handleSchema.parse(handle),
  name: null,
  avatarUrl: null,
  followedByViewer: false,
  followsViewer: false,
  ...rest,
})
const draw = (
  people: Person[],
  total = people.length,
  page = 1,
  reader: PeopleReader = { kind: 'stopped' },
) =>
  withoutBfMarks(
    String(
      peopleListBody(
        { handle: alice, list: 'following', people, page, total, reader },
        'ja',
      ),
    ),
  )

test('F21-AC8: Given a person with a name and a picture, When their row is drawn, Then the name is the link to their profile, over the picture and the handle', () => {
  const row = draw([
    person('bob', {
      name: 'Bob <script>alert(1)</script> & co',
      avatarUrl: '/avatars/2',
    }),
  ])
  expect(row).toContain(
    '<a class="person-name" href="/@bob">Bob &lt;script&gt;alert(1)&lt;/script&gt; &amp; co</a',
  )
  expect(row).not.toContain('<script>')
  expect(row).toMatch(/<span class="person-handle"\s*>@bob\s*<\/span\s*>/)
  // The picture hides itself when it cannot be read, and the letter shows.
  const face = DomUtils.findOne(
    (el) => el.attribs.class === 'person-face',
    parseDocument(row).children,
  )
  expect(face?.attribs['aria-hidden']).toBe('true')
  expect(face && DomUtils.textContent(face)).toBe('B')
  const photo =
    face &&
    DomUtils.getChildren(face).find(
      (node) => node.type === 'tag' && node.name === 'img',
    )
  expect(photo).toMatchObject({
    attribs: {
      'data-cover': '',
      src: '/avatars/2',
      alt: '',
      referrerpolicy: 'no-referrer',
    },
  })
})

test('F28-AC123: Given a person with a picture, When their row is drawn, Then the picture offers its small copy for the 48px it is shown at', () => {
  const row = draw([person('bob', { avatarUrl: '/avatars/2?v=u5' })])
  const photo = DomUtils.findOne(
    (el) => el.name === 'img',
    parseDocument(row).children,
  )
  expect(photo?.attribs).toMatchObject({
    src: '/avatars/2?v=u5',
    srcset: '/avatars/2?v=u5&s=96 96w, /avatars/2?v=u5 256w',
    sizes: '48px',
  })
})

test('F21-AC8: Given a person without a name or a picture, When their row is drawn, Then the handle names them once and its first letter stands for the picture', () => {
  const row = draw([person('carol')])
  expect(row).toMatch(/<a class="person-name" href="\/@carol"\s*>@carol<\/a/)
  expect(row).toMatch(/class="person-face" aria-hidden="true"\s*>C<\/span/)
  expect(row).not.toContain('<img')
  expect(row).not.toContain('person-handle')
})

test('F21-AC19: Given a list that fits one page, When it is drawn, Then there is no way to other pages', () => {
  expect(draw([person('bob')])).not.toContain('people-pages')
})

test('F21-AC19: Given the middle page of a long list, When it is drawn, Then it leads both ways', () => {
  const page = draw([person('bob')], 150, 2)
  expect(page).toContain('rel="prev" href="/@alice/following"')
  expect(page).toContain('rel="next" href="/@alice/following?page=3"')
})

test.each(['following', 'followers'] as const)(
  'F21-AC8: Given an empty %s list in English, When it is drawn, Then no Japanese is left in it',
  (list) => {
    const page = String(
      peopleListBody(
        {
          handle: alice,
          list,
          people: [],
          page: 1,
          total: 0,
          reader: { kind: 'stopped' },
        },
        'en',
      ),
    )
    expect(page).toContain('class="people-none"')
    expect(japaneseOutside(page)).toEqual([])
  },
)

test('F21-AC12: Given a reader who follows one person in the list and not another, When the rows are drawn, Then each has the button for the other state, and the reader’s own row has none', () => {
  const page = draw(
    [
      person('bob', { followedByViewer: true }),
      person('carol'),
      person('dave'),
    ],
    3,
    2,
    { kind: 'member', userId: 'dave' },
  )
  const forms = [...page.matchAll(/<form[\s\S]*?<\/form>/g)].map(
    ([form]) => form,
  )
  expect(forms).toHaveLength(2)
  expect(forms[0]).toContain('action="/follows/bob/release"')
  expect(forms[0]).toContain('aria-label="@bob さんのフォローを解除する"')
  expect(forms[1]).toContain('action="/follows"')
  expect(forms[1]).toContain('name="handle" value="carol"')
  expect(forms[1]).toContain('aria-label="@carol さんをフォローする"')
  // Both return to the list, at its first page.
  for (const form of forms)
    expect(form).toContain('name="slide" value="/@alice/following"')
})

test('F21-AC12: Given a stopped reader reads the list, When the rows are drawn, Then no row has a button', () => {
  expect(draw([person('bob', { followedByViewer: true })])).not.toContain(
    '<form',
  )
})

test('F21-AC43: Given a reader who is not signed in, When the rows are drawn, Then each has a named follow link that opens the prompt, and no form that posts', () => {
  const page = draw(
    [person('bob', { followedByViewer: true }), person('carol')],
    2,
    1,
    { kind: 'signed-out' },
  )
  expect(page).not.toContain('<form')
  const links = [...page.matchAll(/<a\s[^>]*data-login-prompt[^>]*>/g)].map(
    ([link]) => link,
  )
  expect(links).toHaveLength(2)
  expect(links[1]).toContain('data-login-prompt="follow"')
  expect(links[1]).toContain('aria-haspopup="dialog"')
  expect(links[1]).toContain('aria-label="@carol さんをフォローする"')
  expect(links[1]).toContain(
    'href="/follows/new?handle=carol&amp;slide=%2F%40alice%2Ffollowing"',
  )
})

test.each([
  {
    followsViewer: true,
    followed: false,
    badge: true,
    label: 'フォローバック',
  },
  { followsViewer: true, followed: true, badge: true, label: 'フォロー中' },
  { followsViewer: false, followed: false, badge: false, label: 'フォロー' },
])(
  'F21-AC68: Given a person who follows the reader: $followsViewer and the reader follows them: $followed, When the row is drawn, Then the mark is $badge and the button reads $label',
  ({ followsViewer, followed, badge, label }) => {
    const row = draw(
      [person('bob', { followsViewer, followedByViewer: followed })],
      1,
      1,
      { kind: 'member', userId: 'a' },
    )
    expect(row.includes('class="follows-you"')).toBe(badge)
    expect(row).toMatch(
      new RegExp(
        `<button[^>]*>\\s*(?:<span class="state">)?${label}\\s*(?:<|$)`,
      ),
    )
  },
)

test.each<PeopleReader>([
  { kind: 'signed-out' },
  { kind: 'stopped' },
  { kind: 'member', userId: 'bob' },
])(
  'F21-AC69: Given a person who follows the reader, When a reader who may not follow them (%j) sees the row, Then no mark and no Follow back',
  (reader) => {
    const row = draw([person('bob', { followsViewer: true })], 1, 1, reader)
    expect(row).not.toContain('class="follows-you"')
    expect(row).not.toContain('フォローバック')
  },
)
