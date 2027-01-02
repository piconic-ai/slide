import { drizzle } from 'drizzle-orm/d1'
import type { Browser, Locator, Page } from 'playwright'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { saveCitations } from '../citations/store'
import { addExternalTalk } from '../communities/external-talk-store'
import { seedCommunity, seedTalkLink } from '../communities/test-communities'
import { drawnCovers } from '../covers/test-drawn-covers'
import { injectPageScript } from '../pages/inject'
import { pageScript } from '../pages/script'
import { externalSlides, profilePictures, profiles } from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import { openPage } from '../drops/test-browser'
import {
  OWNER_ID,
  seedDeck,
  seedPublic,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'
import { createStickyNote } from '../sticky-notes/store'
import { pictureKey, smallPictureKey } from '../profile/picture-store'
import { smallPng, squarePng } from '../profile/test-picture'
import { openTestBrowser } from '../test-open-browser'
import { facesLoaded, stylesApplied } from '../test-page-ready'
import { getPlatformProxy } from '../test-platform'
import { saveLinkedTranslation } from '../translations/deck-link-store'
import { pageKeyOf } from '../translations/page-key'
import { TRANSLATION_VERSION } from '../translations/prompt'

// The pages are from `pnpm build`; CI builds before testing.
const platform = await getPlatformProxy<Env>({ persist: false })
const db = platform.env.DB
const env = {
  ...testEnv(platform.env),
  CONTENT_ORIGIN: 'https://content.example',
  BROWSER: await drawnCovers(platform.env.IMAGES),
} as unknown as Env
const limits = {
  uncheckedSentencesAccepted: true,
  monthlyBudgetUnits: 100,
  authorMonthlyBudgetUnits: 10,
  unitsPerMillionChars: 100,
  authorWindowSeconds: 60,
  authorPagesPerWindow: 10,
  maxSentences: 10,
  maxSentenceChars: 100,
  maxTotalChars: 1000,
}
const POLL = { timeout: 10_000 }

let browser: Browser
let reader: string
beforeAll(async () => {
  await applyMigrations(db)
  await signIn(env)
  reader = await signIn(env, 'reader', { id: 'reader' })
  await seedCommunity(db, {
    id: 1,
    handle: 'meetup',
    links: ['https://meetup.connpass.com/'],
  })
  for (const n of [1, 2, 3]) {
    // Of a title in the language of the page, which waits for no translation.
    await seedPublic(db, `talk-${n}`, 100 - n, `発表 ${n}`)
    await seedTalkLink(db, {
      deckId: `talk-${n}`,
      url: 'https://meetup.connpass.com/event/1/',
      title: 'Meetup #1',
    })
  }
  // Presented at one event before the other.
  const again = await seedPublic(db, 'talk-again', 50, 'もう一度')
  // It quotes slides of the reader, who finds it on their own page.
  await seedPublic(db, 'quoted', 0, '元の話', 'reader')
  await saveCitations(db, again, [
    { handle: 'reader', slug: 'quoted', page: 0 },
  ])
  for (const [event, title] of [
    [8, 'Meetup #0'],
    [7, 'Meetup, again'],
  ])
    await seedTalkLink(db, {
      deckId: 'talk-again',
      url: `https://meetup.connpass.com/event/${event}/`,
      title: String(title),
    })
  // On another site, with nobody named.
  await addExternalTalk(db, {
    meetingUrl: 'https://meetup.connpass.com/event/2/',
    url: 'https://slides.example/nobody',
    title: 'Talk elsewhere',
    presenter: '',
    communityId: 1,
    addedBy: OWNER_ID,
    playerUrl: null,
    now: 200,
  })
  // By somebody whose name the addresses of such slides begin with.
  await addExternalTalk(db, {
    meetingUrl: 'https://meetup.connpass.com/event/4/',
    url: 'https://slides.example/view',
    title: 'Talk elsewhere',
    presenter: 'view',
    communityId: 1,
    addedBy: OWNER_ID,
    playerUrl: null,
    now: 200,
  })
  const orm = drizzle(db)
  // The author of the first ones has a name and a picture.
  await orm.insert(profiles).values({ user_id: OWNER_ID, name: 'Owner' })
  await orm
    .insert(profilePictures)
    .values({ user_id: OWNER_ID, uploaded_at: 5000 })
  await env.UPLOADS.put(pictureKey(OWNER_ID), squarePng())
  await env.UPLOADS.put(smallPictureKey(OWNER_ID), smallPng())
  // And one there of an author here, who goes by a name.
  await orm.insert(profiles).values({ user_id: 'reader', name: 'みお' })
  await seedDeck(db, 'kept-elsewhere', 'reader')
  await orm.insert(externalSlides).values({
    deck_id: 'kept-elsewhere',
    source_url: 'https://slides.example/mio',
    normalized_url: 'https://slides.example/mio',
    title: 'Slides of Mio',
    published_at: 1,
  })
  await seedTalkLink(db, {
    deckId: 'kept-elsewhere',
    owner: 'reader',
    url: 'https://meetup.connpass.com/event/3/',
    title: 'Meetup #3',
  })
  browser = await openTestBrowser()
}, 60_000)
afterAll(async () => {
  await browser?.close()
  await platform.dispose()
}, 60_000)

type Box = Readonly<{
  left: number
  top: number
  width: number
  height: number
}>
/** Where the slide, its two discs and the logo stand, and the colours of the discs. */
type Laid = Readonly<{
  slide: Box
  discs: readonly Box[]
  colours: readonly string[]
  logo: Box
  /** For each of AROUND what it says and where it is, or null for none. */
  around: readonly (Readonly<{ words: string | null; at: Box }> | null)[]
}>
/** What stands around a slide when its page begins, as the page names it. */
const AROUND = [
  '.author-face',
  '.author-link > span:last-child',
  '.author-event > span:last-child',
  '.share-trigger',
  '.more-menu > summary',
  '.viewer-page-controls > button:first-child',
  '.viewer-page-controls > button:nth-child(2)',
  '.viewer-fullscreen-trigger',
  '.viewer-vertical-trigger',
  '.sticky-trigger > .sticky-mark',
  '.viewer-title > h1',
]

/** The list, with the first covers there, on a screen of a size. */
async function list(
  path: string,
  size: Readonly<{ width: number; height: number }>,
  hold?: Promise<void>,
  covers = 2,
  cookie = '',
  service = env,
) {
  const context = await browser.newContext({ locale: 'ja-JP', viewport: size })
  const { page } = await openPage(browser, service, path, {
    context,
    cookie,
    hold: (_method, asked) =>
      asked !== path && /^\/(@[^/]+|view)\/.+$/.test(asked) ? hold : undefined,
  })
  await stylesApplied(page)
  await expect
    .poll(
      () =>
        page
          .locator('a.slide > :first-child > img[data-cover]')
          .evaluateAll(
            (covers) =>
              covers.filter((cover) => (cover as HTMLImageElement).naturalWidth)
                .length,
          ),
      POLL,
    )
    .toBeGreaterThanOrEqual(covers)
  // The letters of what its page begins with are asked for as one comes to a cover.
  await page.locator('a.slide').first().hover()
  await facesLoaded(page)
  await page.addInitScript(noteHandedOver)
  return page
}

type Noted = { handedOver?: 'under the picture' | 'alone' }
/** What the picture of an author that the list handed over left behind as it went. */
function noteHandedOver() {
  new MutationObserver((changes) => {
    for (const { target, removedNodes } of changes)
      if ([...removedNodes].some(({ nodeName }) => nodeName === 'CANVAS')) {
        const own = (target as Element).querySelector('img')
        const isThere = own?.complete && own.naturalWidth > 0
        ;(window as Noted).handedOver = isThere ? 'under the picture' : 'alone'
      }
  }).observe(document, { childList: true, subtree: true })
}

/**
 * Presses the first slide, and tells what is over the list at once and where it
 * all comes to rest. It is asked for before the press: a page that is about to
 * leave answers nothing new.
 */
const pressed = (page: Page) =>
  page.evaluate((names) => {
    const box = (element: Element) => {
      const { left, top, width, height } = element.getBoundingClientRect()
      return { left, top, width, height }
    }
    /** The first line of a name that is there to be read. */
    const line = (name: Element | null | undefined) => {
      if (!name?.getClientRects().length) return null
      const letters = document.createRange()
      letters.selectNodeContents(name)
      const { left, top, width, height } = letters.getClientRects()[0]!
      return { left, top, width, height }
    }
    const link = document.querySelector<HTMLAnchorElement>('a.slide')!
    const cover = box(link.firstElementChild!)
    const face = link.querySelector('.cover-author')
    const author = face && {
      face: box(face),
      name: line(
        link.querySelector('.cover-name') ??
          link.previousElementSibling?.querySelector('.slide-by'),
      ),
    }
    const { width, scale } = getComputedStyle(link, '::before')
    const disc = Number.parseFloat(width) * Number.parseFloat(scale)
    // A title under the cover leads the same way.
    const title =
      link.parentElement!.querySelector<HTMLElement>('.citation-title')
    ;(title ?? link).click()
    const over = document.querySelector<HTMLElement>('.opening')!
    const moves = over.getAnimations({ subtree: true })
    const stage = over.querySelector('.stage')!
    const start = {
      slide: box(stage),
      author: author && {
        face: box(over.querySelector('.author-face')!),
        name: line(over.querySelector('.author-link > :last-child')),
      },
      disc: box(over.querySelector('.opening-disc')!),
      longest: Math.max(
        ...moves.map((move) =>
          Number(move.effect!.getComputedTiming().endTime),
        ),
      ),
    }
    // WebKit lets no time pass on a page that it is about to leave.
    for (const move of moves) move.finish()
    // To ask what is seen at a place: nothing in it is there to be pressed.
    over.querySelector<HTMLElement>('.opening-room')!.inert = false
    over.querySelector<HTMLElement>('.opening-discs')!.style.pointerEvents =
      'auto'
    const isSeen = (part: Element) => {
      const { left, top, width, height } = box(part)
      const seen = document.elementFromPoint(left + width / 2, top + height / 2)
      const isThere = getComputedStyle(part).visibility === 'visible'
      return isThere && (part.contains(seen) || Boolean(seen?.contains(part)))
    }
    const discs = [...over.querySelectorAll('.opening-disc')]
    return {
      cover,
      author,
      disc,
      faces: over.querySelectorAll('.author-face > canvas').length,
      start,
      shown: [
        stage.querySelectorAll('canvas').length,
        stage.querySelector('.slide-title')!.textContent,
      ],
      rest: {
        slide: box(stage),
        discs: discs.map(box),
        colours: discs.map((disc) => getComputedStyle(disc).backgroundColor),
        logo: box(over.querySelector('.site-header .logo')!),
        around: names.map((name) => {
          const part = over.querySelector('.slide-page ' + name)
          return part?.getClientRects().length && isSeen(part)
            ? { words: part.textContent, at: box(part) }
            : null
        }),
      } satisfies Laid,
    }
  }, AROUND)

/** The same of the page of the slide itself, whose discs are drawn by its styles. */
const laid = (page: Page): Promise<Laid> =>
  page.evaluate((names) => {
    const box = (element: Element) => {
      const { left, top, width, height } = element.getBoundingClientRect()
      return { left, top, width, height }
    }
    const room = document.querySelector('.slide-discs')!
    const discs = ['::before', '::after'].map((disc) =>
      getComputedStyle(room, disc),
    )
    return {
      slide: box(document.querySelector('.slide-page > .stage')!),
      colours: discs.map((style) => style.backgroundColor),
      discs: discs.map((style) => {
        const { left, top } = box(room)
        return {
          left: left + Number.parseFloat(style.left),
          top: top + Number.parseFloat(style.top),
          width: Number.parseFloat(style.width),
          height: Number.parseFloat(style.height),
        }
      }),
      logo: box(document.querySelector('.site-header .logo')!),
      around: names.map((name) => {
        const part = document.querySelector('main .slide-page ' + name)
        return part?.getClientRects().length
          ? { words: part.textContent, at: box(part) }
          : null
      }),
    }
  }, AROUND)

const near = (seen: Box, meant: Box, at: string) => {
  for (const side of ['left', 'top', 'width', 'height'] as const)
    expect(Math.abs(seen[side] - meant[side]), `${at}: ${side}`).toBeLessThan(1)
}

/** Everything that AROUND names, but for one of the two ways to look at the slides. */
const ALL = AROUND.length - 1
test.each([
  ['/', { width: 1280, height: 800 }, 2, ALL, 'face'],
  ['/', { width: 390, height: 844 }, 2, ALL, 'face and name'],
  // Low for its width: what stands on the discs comes in with them.
  [
    '/link/connpass.com/event/1',
    { width: 1100, height: 600 },
    2,
    ALL,
    'face and name',
  ],
  // Its title alone, and nobody's name on its page, nor anyone to share it for. It
  // turns its own pages.
  ['/link/connpass.com/event/2', { width: 390, height: 844 }, 0, 3, 'nobody'],
  [
    '/link/connpass.com/event/4',
    { width: 390, height: 844 },
    0,
    5,
    'face and name',
  ],
  // It turns its own pages, and all the rest is there.
  ['/@reader', { width: 1280, height: 800 }, 0, ALL - 3, 'nobody'],
])(
  'F53-AC1, F53-AC3, F53-AC4, F53-AC20, F53-AC21, F53-AC23: Given %s in a window of %o and a page of a slide that is late, When the slide is pressed, Then its cover sets out from its place at once, with the author on its corner, and comes to rest within half a second where that page has the slide, between discs of its colours that grow out of those on the cover, and what stands around it there is there already',
  async (path, size, covers, around, listed) => {
    const late = Promise.withResolvers<void>()
    const page = await list(path, size, late.promise, covers)
    // Theirs is on the covers of gatherings, and not on their own page.
    const pictured = covers > 0
    if (pictured)
      await page.waitForFunction(
        () =>
          document.querySelector<HTMLImageElement>('.cover-author > img')
            ?.naturalWidth,
      )
    const { cover, author, disc, faces, start, rest, shown } =
      await pressed(page)
    expect(faces).toBe(pictured ? 1 : 0)
    near(start.slide, cover, 'at the start')
    // The author sets out with it from its corner, where the list has them.
    expect(!author ? 'nobody' : author.name ? 'face and name' : 'face').toBe(
      listed,
    )
    if (author) near(start.author!.face, author.face, 'the face at the start')
    if (author?.name)
      near(start.author!.name!, author.name, 'the name at the start')
    // The mouse is on the cover, whose discs look out as far.
    expect(disc).toBeGreaterThan(0)
    expect(Math.abs(start.disc.width - disc)).toBeLessThan(1)
    expect(start.longest).toBeLessThanOrEqual(500)
    expect(shown).toEqual(
      covers
        ? [1, '']
        : [0, expect.stringMatching(/^(Talk elsewhere|Slides of Mio)$/)],
    )

    late.resolve()
    await page.locator('main .slide-page').waitFor()
    await stylesApplied(page)
    await facesLoaded(page)
    const there = await laid(page)
    // It does not go back to a letter: the picture that the list had is there until
    // the page can draw its own.
    await expect
      .poll(() => page.evaluate(() => (window as Noted).handedOver), POLL)
      .toBe(pictured ? 'under the picture' : undefined)
    near(rest.slide, there.slide, 'the slide')
    near(rest.logo, there.logo, 'the logo')
    expect(rest.discs).toHaveLength(2)
    for (const [n, disc] of rest.discs.entries())
      near(disc, there.discs[n]!, `disc ${n}`)
    expect(rest.colours).toEqual(there.colours)
    expect(rest.around.filter(Boolean)).toHaveLength(around)
    for (const [n, name] of AROUND.entries()) {
      const [seen, meant] = [rest.around[n], there.around[n]]
      expect(seen?.words?.trim(), name).toBe(meant?.words?.trim())
      if (seen && meant) near(seen.at, meant.at, name)
    }
    if (pictured) {
      // Where its own is gone by the time that the page asks for it, that one goes too.
      const seen = await page.locator('main .author-face').evaluate((face) => {
        const handed = document.createElement('canvas')
        face.insertBefore(handed, face.firstChild)
        const before = getComputedStyle(handed).display
        face.querySelector('img')!.hidden = true
        return [before, getComputedStyle(handed).display]
      })
      expect(seen).toEqual(['block', 'none'])
    }
    await page.context().close()
  },
)

test.each([
  ['/link/connpass.com/event/7', { width: 390, height: 844 }, ALL - 1],
  // The marks are under the event here, and come with it.
  ['/link/connpass.com/event/7', { width: 1280, height: 800 }, ALL - 3],
  // Of no event, and it is the title of the slide that is pressed.
  ['/@reader/cited', { width: 390, height: 844 }, ALL - 1],
])(
  'F53-AC21, F03-AC302: Given %s, a list of something else than the first event of a slide, in a window of %o, When the slide is pressed and its page comes late, Then the name of the first event comes with that page, and nothing moves for it',
  async (path, size, around) => {
    const late = Promise.withResolvers<void>()
    const page = await list(path, size, late.promise, 1)
    const { author, start, rest } = await pressed(page)
    near(start.author!.face, author!.face, 'the face at the start')
    near(start.author!.name!, author!.name!, 'the name at the start')
    late.resolve()
    await page.locator('main .slide-page').waitFor()
    await stylesApplied(page)
    await facesLoaded(page)
    const there = await laid(page)
    const event = AROUND.indexOf('.author-event > span:last-child')
    expect(rest.around[event]?.words ?? '').toBe('')
    expect(there.around[event]?.words).toBe('Meetup #0')
    const told = rest.around.flatMap((seen, n) =>
      seen && n !== event
        ? [[seen, there.around[n]!, AROUND[n]!] as const]
        : [],
    )
    expect(told).toHaveLength(around)
    for (const [seen, meant, name] of told) near(seen.at, meant.at, name)
    await page.context().close()
  },
)

test('F53-AC18, F53-AC19: Given lists in another language than the titles in them, When a slide is pressed before its cover is there and its page comes late, Then a title whose translation is kept stands at once where that page has it, and in the place of the cover, in the words of the page, and one that nobody had translated stands there in its own', async () => {
  const service = { ...env, TRANSLATION_LIMITS: limits } as unknown as Env
  const key = await pageKeyOf({
    sentences: ['もう一度'],
    target: 'en',
    version: TRANSLATION_VERSION,
  })
  const translation = { kind: 'translated', texts: ['Once more'] } as const
  await saveLinkedTranslation(db, {
    deckId: 'talk-again',
    key,
    translation,
    now: 1,
  })
  const title = AROUND.indexOf('.viewer-title > h1')
  const size = { width: 390, height: 844 }
  for (const [event, covers, words] of [
    [1, 2, '発表 1'],
    [7, 1, 'Once more'],
  ] as const) {
    const late = Promise.withResolvers<void>()
    const page = await list(
      `/link/connpass.com/event/${event}`,
      size,
      late.promise,
      covers,
      'language=en',
      service,
    )
    await page
      .locator('a.slide > :first-child > img[data-cover]')
      .first()
      .evaluate((cover) => {
        ;(cover as HTMLImageElement).hidden = true
      })
    // What stands for the slides on their page goes once their frame has loaded, so
    // it is written down as it comes.
    await page.addInitScript(() => {
      new MutationObserver(() => {
        const cover = document.querySelector('.stage > .opened-cover')
        if (cover) Object.assign(window, { covered: cover.textContent })
      }).observe(document, { childList: true, subtree: true })
    })
    const { rest, shown } = await pressed(page)
    expect(shown).toEqual([0, words])
    late.resolve()
    await page.locator('main .slide-page').waitFor()
    await stylesApplied(page)
    await facesLoaded(page)
    const there = await laid(page)
    expect(rest.around[title]?.words).toBe(words)
    expect(there.around[title]?.words).toBe(words)
    expect(
      await page
        .locator('main .viewer-title > h1')
        .evaluate((h1) => h1.checkVisibility({ checkOpacity: true })),
    ).toBe(true)
    near(rest.around[title]!.at, there.around[title]!.at, 'the title')
    expect(await page.evaluate(() => Reflect.get(window, 'covered'))).toBe(
      words,
    )
    await page.context().close()
  }
})

test.each([
  { width: 1280, height: 720 },
  { width: 390, height: 844 },
])(
  'F53-AC4, F48-AC137: Given a reader with a note on the first slide of a list, in a window of %o, When it is pressed and its page comes late, Then its cover comes to rest where that page has the slide beside the note, and without one where it always does',
  async (size) => {
    const first = '/@owner/talk-1'
    const at = async (note: boolean) => {
      const late = Promise.withResolvers<void>()
      // Before the list is opened, which asks but once.
      if (note)
        await createStickyNote(db, {
          id: 'note',
          userId: 'reader',
          deck: {
            deckId: 'talk-1',
            slug: 'talk-1',
            title: 'talk-1',
            authorHandle: 'owner',
          },
          input: { note: 'Memo', page: 1, color: 'yellow' },
          now: 1,
        })
      const page = await list('/', size, late.promise, 2, reader)
      const pressable = page.locator('a.slide').first()
      expect(await pressable.getAttribute('href')).toBe(first)
      // A list asks as one comes to a cover, once it knows who that is.
      await expect
        .poll(async () => {
          await page.mouse.move(0, 0)
          await pressable.hover()
          return page.evaluate(() => sessionStorage.getItem('noted-slides'))
        }, POLL)
        .toContain(note ? first : '"slides":[]')
      const { rest } = await pressed(page)
      late.resolve()
      await page.locator('main .slide-page').waitFor()
      await stylesApplied(page)
      const there = await laid(page)
      near(rest.slide, there.slide, `the slide, with a note: ${note}`)
      for (const [n, disc] of rest.discs.entries())
        near(disc, there.discs[n]!, `disc ${n}, with a note: ${note}`)
      await page.context().close()
      return rest.slide.width
    }
    const without = await at(false)
    const beside = await at(true)
    await db.prepare('DELETE FROM sticky_notes').run()
    expect(beside < without).toBe(size.width === 1280)
  },
)

/** Lets no press leave the page, so that it can be looked at in its own time. */
const stay = (page: Page) =>
  page.evaluate(() =>
    document.addEventListener('click', (event) => event.preventDefault()),
  )
/** How much is over the list, and the titles of the covers that are away from it. */
const away = (page: Page) =>
  page.evaluate(() => ({
    over: document.querySelectorAll('.opening').length,
    covers: [...document.querySelectorAll<HTMLElement>('a.slide')].flatMap(
      (link) =>
        getComputedStyle(link.firstElementChild!).visibility === 'hidden'
          ? [link.getAttribute('aria-label')]
          : [],
    ),
  }))
const nothing = { over: 0, covers: [] }

test('F53-AC4, F53-AC21: Given a cover and a title that the list shows translated, When the slide is pressed, Then the translated cover is what moves, and the title is there as the list has it', async () => {
  const page = await list('/', { width: 1280, height: 800 })
  await stay(page)
  await page.route('**/translated.svg', (route) =>
    route.fulfill({
      contentType: 'image/svg+xml',
      // Tall, and red only where the list shows it.
      body: `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="2700"><path d="M0 0h480v2700H0z"/><path fill="red" d="M0 1205h480v290H0z"/></svg>`,
    }),
  )
  expect(
    await page.evaluate(async () => {
      const link = document.querySelector<HTMLElement>('a.slide')!
      // It lies over the original (src/share/translated-image-client.ts).
      const layer = new Image()
      layer.src = '/translated.svg'
      await layer.decode()
      link.firstElementChild!.appendChild(layer)
      link.querySelector<HTMLImageElement>('img[data-cover]')!.alt = 'Talk 1'
      link.querySelector('.slide-title')!.textContent = 'プレゼン 1'
      link.click()
      const picture = document.querySelector<HTMLCanvasElement>(
        '.opening .slide-face > canvas',
      )!
      const seen = picture.getContext('2d')!
      const { width, height } = picture
      return [
        document.querySelector('.opening h1')!.textContent,
        [width, height],
        ...[1, height - 2].map((y) => [
          ...seen.getImageData(width / 2, y, 1, 1).data,
        ]),
      ]
    }),
  ).toEqual(['プレゼン 1', [960, 540], [255, 0, 0, 255], [255, 0, 0, 255]])
  await page.context().close()
})

test.each([
  [
    'comes back to the list as the browser kept it',
    () => {
      const tell = (name: string) =>
        window.dispatchEvent(new PageTransitionEvent(name, { persisted: true }))
      tell('pagehide')
      // Safari on a phone has it at the top as it is shown again.
      window.scrollTo(0, 0)
      tell('pageshow')
    },
  ],
  [
    'stops the browser from leaving',
    () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    },
  ],
] as const)(
  'F53-AC8, F53-AC11: Given a slide that was opened from a list scrolled down, When the reader %s, Then the slide goes back to its cover, and the list is where and as it was',
  async (_, happens) => {
    const page = await list('/link/connpass.com/event/1', {
      width: 390,
      height: 500,
    })
    await stay(page)
    await page.evaluate(() => window.scrollTo(0, 300))
    const card = page.locator('a.slide').nth(1)
    const before = await card.boundingBox()
    await card.press('Enter')
    expect(await away(page)).toEqual({ over: 1, covers: ['発表 2'] })

    await page.evaluate(happens)
    // Under it the list can be pressed while the slide is on its way.
    expect(
      await page.locator('.opening').evaluate((over) => {
        const slide = over.querySelector('.stage')!
        const cover = document.querySelectorAll('a.slide')[1]!
        slide.getAnimations()[0]!.finish()
        const [ends, at] = [slide, cover.firstElementChild!].map((part) => {
          const { left, top, width, height } = part.getBoundingClientRect()
          return [left, top, width, height].map(Math.round)
        })
        return [(over as HTMLElement).inert, String(ends) === String(at)]
      }),
    ).toEqual([true, true])
    await expect.poll(() => away(page), POLL).toEqual(nothing)
    expect(await card.boundingBox()).toEqual(before)
    expect(await page.evaluate(() => window.scrollY)).toBe(300)
    await page.context().close()
  },
)

test('F53-AC24: Given a slide that was opened from a list, When the reader swipes back and the browser draws nothing of the list for a while, Then the slide waits in its place, and sets out for its cover with the second frame, slowly enough for a late one to find it on its way', async () => {
  const page = await list('/', { width: 390, height: 800 })
  await stay(page)
  await page.locator('a.slide').first().press('Enter')
  const { states, early } = await page.evaluate(async () => {
    const draw = window.requestAnimationFrame.bind(window)
    const held: FrameRequestCallback[] = []
    window.requestAnimationFrame = (callback) => held.push(callback)
    window.dispatchEvent(
      new PageTransitionEvent('pageshow', { persisted: true }),
    )
    const slide = document.querySelector('.opening .stage')!
    const states = []
    for (let frames = 0; frames < 3; frames += 1) {
      const { playState, currentTime } = slide.getAnimations()[0]!
      states.push(playState === 'paused' ? currentTime : playState)
      for (const callback of held.splice(0)) callback(performance.now())
      await new Promise(draw)
    }
    window.requestAnimationFrame = draw
    const move = slide.getAnimations()[0]!
    const end = move.effect!.getComputedTiming().endTime!
    const [whole, late, small] = [0, 40, end].map((time) => {
      move.currentTime = time
      return slide.getBoundingClientRect().width
    }) as [number, number, number]
    return { states, early: (whole - late) / (whole - small) }
  })
  expect(states).toEqual([0, 0, 'running'])
  expect(early).toBeGreaterThan(0.05)
  expect(early).toBeLessThan(0.3)
  await expect.poll(() => away(page), POLL).toEqual(nothing)
  await page.context().close()
})

test('F53-AC8: Given a slide being opened, When a press falls on it, Enter is held down, another slide is opened by the keyboard, or the list gives way to another page, Then it goes on as it began, one slide at a time is over the list, and nothing of them stays', async () => {
  const page = await list('/', { width: 1280, height: 800 })
  await stay(page)
  const slides = page.locator('a.slide')
  await slides.nth(0).press('Enter')
  await page
    .locator('.opening')
    .evaluate((over) => ((over as HTMLElement).dataset.first = ''))
  await page.mouse.click(640, 400)
  await slides.nth(0).press('Enter')
  expect(await page.locator('.opening[data-first]').count()).toBe(1)
  expect(await away(page)).toEqual({ over: 1, covers: ['発表 1'] })
  await slides.nth(2).press('Enter')
  expect(await away(page)).toEqual({ over: 1, covers: ['発表 3'] })
  await page.evaluate(() => window.dispatchEvent(new PopStateEvent('popstate')))
  expect(await away(page)).toEqual(nothing)

  // Taken back before the browser has heard of it.
  const followed = await page.evaluate(async () => {
    let presses = 0
    document.addEventListener('click', () => (presses += 1))
    document.querySelector<HTMLElement>('a.slide')!.click()
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    const moves = document
      .querySelector('.opening')!
      .getAnimations({ subtree: true })
    await Promise.all(moves.map(({ finished }) => finished))
    return presses
  })
  expect(followed).toBe(0)
  await expect.poll(() => away(page), POLL).toEqual(nothing)
  await page.context().close()
})

test.each([
  ['presses Escape', 'Escape', () => {}, '/'],
  [
    'presses where the slide will be, after a while',
    'a',
    () =>
      window.addEventListener('keydown', () => {
        const later = performance.now() + 60_000
        performance.now = () => later
        document.querySelector<HTMLElement>('.opening .stage')!.click()
      }),
    '/',
  ],
  [
    'goes to another page',
    'a',
    () =>
      window.addEventListener('keydown', () =>
        document
          .querySelector<HTMLElement>('a[href="/link/connpass.com/event/1"]')!
          .click(),
      ),
    '/link/connpass.com/event/1',
  ],
] as const)(
  'F53-AC8: Given a slide that was pressed and whose page is late, When the reader %s, Then that page does not come any more, and nothing of it stays',
  async (_, key, does, path) => {
    const late = Promise.withResolvers<void>()
    const page = await list('/', { width: 1280, height: 800 }, late.promise)
    const slide = /\/@[^/]+\/talk-1$/
    // A page that is about to leave takes nothing but keys.
    await page.evaluate(does)
    const asked = page.waitForRequest(slide)
    await page.evaluate(() =>
      document.querySelector<HTMLElement>('a.slide')!.click(),
    )
    const request = await asked
    const given = page.waitForEvent('requestfailed', (it) => it === request)
    // The list under it does not go with the keys.
    await page.keyboard.press('PageDown')
    await page.keyboard.press(key)
    await given
    late.resolve()
    await expect.poll(() => new URL(page.url()).pathname, POLL).toBe(path)
    await expect.poll(() => away(page), POLL).toEqual(nothing)
    expect(await page.evaluate(() => window.scrollY)).toBe(0)
    expect(await handed(page)).toBeNull()
    await page.context().close()
  },
)

test('F53-AC6, F53-AC7: Given a reader who wants less motion, a press that asks for a window of its own, or a browser that cannot draw the cover, When a slide is pressed, Then the browser follows the link and nothing is drawn over the list', async () => {
  const page = await list('/', { width: 1280, height: 800 })
  /** Whether the press was left to the browser, and what it drew. */
  const press = (keys: { metaKey?: boolean; ctrlKey?: boolean }) =>
    page.evaluate(async (keys) => {
      let left: boolean | undefined
      document.addEventListener(
        'click',
        (event) => {
          left = !event.defaultPrevented
          event.preventDefault()
        },
        { once: true },
      )
      document
        .querySelector('a.slide')!
        .dispatchEvent(
          new MouseEvent('click', { bubbles: true, cancelable: true, ...keys }),
        )
      // As far as it comes without a frame.
      await new Promise((resolve) => queueMicrotask(() => resolve(null)))
      return [left, document.querySelectorAll('.opening').length]
    }, keys)
  /** Asks for less motion or not, and waits until the page has heard of it. */
  const calm = async (reducedMotion: 'reduce' | 'no-preference') => {
    const heard = await page.evaluateHandle(() => ({
      change: new Promise<void>((resolve) =>
        matchMedia('(prefers-reduced-motion: reduce)').addEventListener(
          'change',
          () => resolve(),
          { once: true },
        ),
      ),
    }))
    await page.emulateMedia({ reducedMotion })
    await heard.evaluate(({ change }) => change)
  }
  expect(await press({ metaKey: true })).toEqual([true, 0])
  expect(await press({ ctrlKey: true })).toEqual([true, 0])
  await calm('reduce')
  expect(await press({})).toEqual([true, 0])
  await calm('no-preference')
  await page.evaluate(() => {
    const { getContext } = HTMLCanvasElement.prototype
    HTMLCanvasElement.prototype.getContext = () => {
      HTMLCanvasElement.prototype.getContext = getContext
      throw new Error('An old browser')
    }
  })
  expect(await press({})).toEqual([true, 0])
  // Where none of it holds, the same press draws first.
  expect(await press({})).toEqual([undefined, 1])
  await page.context().close()
})

/** What a list has left for the page of a slide. */
const handed = (page: Page) =>
  page.evaluate(() => sessionStorage.getItem('opened-slide'))
/** Sooner than a cover goes when nothing says that its slides are there. */
const SOON = { state: 'detached', timeout: 5_000 } as const
const DECK = /content\.example/

/** Slides as the service gives them, with its own script before all of theirs. */
const slidesWith = (head: string, body: string) =>
  injectPageScript(
    `<!doctype html><html><head>${head}</head><body>${body}</body></html>`,
    pageScript(TEST_ORIGIN),
  )!

/** Whether the slides have said which page they are at. */
const toldPage = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<boolean>((resolve) => {
        const frame = document.querySelector<HTMLIFrameElement>('iframe#deck')!
        addEventListener(
          'message',
          ({ data }) => data?.type === 'slide:page' && resolve(true),
        )
        frame.contentWindow!.postMessage({ type: 'slide:page-request' }, '*')
        setTimeout(() => resolve(false), 100)
      }),
  )

test('F53-AC1, F53-AC4: Given a slide opened from a list whose slides say their page long before there is anything of them, When they are drawn, Then the cover of the list stood where the slide is until then, though they still load, and a page that is read again shows none', async () => {
  const page = await list('/link/connpass.com/event/1', {
    width: 1280,
    height: 800,
  })
  let own = Promise.withResolvers<void>()
  await page.route(DECK, async (route) => {
    const { pathname } = new URL(route.request().url())
    if (pathname === '/never.png') return
    if (pathname !== '/own.js')
      return route.fulfill({
        contentType: 'text/html',
        body: slidesWith(
          '<script src="/own.js"></script>',
          '<h1>Slides</h1><img src="/never.png">',
        ),
      })
    await own.promise
    await route.fulfill({ contentType: 'text/javascript', body: '' })
  })
  /** A picture of 20 by 20 fields, by the colour of each. */
  const fields = (of: Locator) =>
    of.evaluate((picture: HTMLImageElement | HTMLCanvasElement) => {
      const canvas = document.createElement('canvas')
      ;[canvas.width, canvas.height] = [480, 270]
      const seen = canvas.getContext('2d')!
      seen.drawImage(picture, 0, 0, 480, 270)
      return Array.from({ length: 400 }, (_, n) => {
        const [x, y] = [(n % 20) * 24 + 12, Math.floor(n / 20) * 13.5 + 7]
        return [...seen.getImageData(x, y, 1, 1).data]
      }).flat()
    })
  await page.addInitScript(() => {
    const reading = new MutationObserver(() => {
      if (!document.querySelector('.stage > iframe')) return
      reading.disconnect()
      requestAnimationFrame(() =>
        Object.assign(window, {
          covered: !!document.querySelector('.stage > .opened-cover'),
        }),
      )
    })
    reading.observe(document, { childList: true, subtree: true })
  })
  const link = page.locator('a.slide').first()
  const cover = await fields(link.locator('> :first-child > img[data-cover]'))
  const sent: string[] = []
  page.on('request', (request) => sent.push(new URL(request.url()).pathname))
  await link.click()
  await page.locator('main .slide-page').waitFor()
  await stylesApplied(page)
  const shown = page.locator('.stage > .opened-cover')
  // There is one of them, not the picture of the first page as well (F03-AC290).
  const picture = page.locator('.first-picture')
  expect(await picture.isVisible()).toBe(false)
  // It was there from the first picture that could show the frame.
  expect(
    await page.evaluate(() => (window as { covered?: boolean }).covered),
  ).toBe(true)
  await expect.poll(() => toldPage(page), POLL).toBe(true)
  const seen = await fields(shown.locator('canvas'))
  const apart = seen.map((colour, n) => Math.abs(colour - cover[n]!))
  expect(apart.reduce((sum, one) => sum + one) / apart.length).toBeLessThan(8)
  const [over, stage] = [
    await shown.boundingBox(),
    await page.locator('.stage').boundingBox(),
  ]
  expect(over!.width).toBeCloseTo(stage!.width, 0)
  expect(over!.height).toBeCloseTo(stage!.height, 0)

  own.resolve()
  await shown.waitFor(SOON)
  // Nor was that sent for, as it was not to be seen.
  expect(sent).not.toContain(
    new URL((await picture.getAttribute('src'))!, TEST_ORIGIN).pathname,
  )
  // Nothing is left of it, nor is anything made of what is not whole.
  for (const kept of [null, { title: '発表 1', picture: 'cut' }]) {
    expect(await handed(page)).toBeNull()
    await page.evaluate((kept) => {
      const path = location.pathname
      if (kept)
        sessionStorage.setItem(
          'opened-slide',
          JSON.stringify({ path, ...kept }),
        )
    }, kept)
    await page.reload({ waitUntil: 'commit' })
    await page.locator('main .slide-page').waitFor()
    await page.waitForFunction(() => document.readyState !== 'loading')
    expect(await shown.count()).toBe(0)
  }

  // Where the words came with the page it stays until the slides are translated, too, and
  // goes at once then (F50-AC301).
  own = Promise.withResolvers<void>()
  await page.goto(`${TEST_ORIGIN}/link/connpass.com/event/1`)
  await link.click()
  await shown.waitFor()
  await page
    .locator('.stage > iframe')
    .evaluate((frame) => frame.setAttribute('data-words-kept', ''))
  const [drawn, translated] = await Promise.all(
    ['slide:shown', 'slide:translated'].map((type) =>
      page.evaluateHandle((type) => {
        const stands = () =>
          !!document.querySelector('.opened-cover:not(.going)')
        const later = new Promise<boolean>((resolve) =>
          addEventListener('message', ({ data }) => {
            // It takes two frames to go.
            const look = (left: number) =>
              left
                ? requestAnimationFrame(() => look(left - 1))
                : resolve(stands())
            if (data?.type === type) look(4)
          }),
        )
        return { later }
      }, type),
    ),
  )
  own.resolve()
  expect(await drawn!.evaluate(({ later }) => later)).toBe(true)
  await page
    .locator('iframe#deck')
    .contentFrame()
    .locator('html')
    .evaluate(() => parent.postMessage({ type: 'slide:translated' }, '*'))
  expect(await translated!.evaluate(({ later }) => later)).toBe(false)

  // Turned before there is anything of them, they are not at the page of the cover.
  own = Promise.withResolvers<void>()
  await page.goto(`${TEST_ORIGIN}/link/connpass.com/event/1`)
  await link.click()
  await shown.waitFor()
  await expect.poll(() => toldPage(page), POLL).toBe(true)
  await page
    .locator('iframe#deck')
    .contentFrame()
    .locator('html')
    .evaluate(() => {
      location.hash = '2'
    })
  await shown.waitFor(SOON)
  await page.context().close()
})

test('F03-AC290: Given late slides that were not opened from a list, When their first page is opened, Then its picture stands in their place until they are drawn, however long after their frame has loaded', async () => {
  const context = await browser.newContext({ locale: 'ja-JP' })
  const drawn = Promise.withResolvers<void>()
  await context.exposeFunction('drawn', () => drawn.promise)
  await context.addInitScript(() => {
    // What stands in the place of the slides, picture by picture. Whether they are drawn
    // is what they say: no script sees whether the browser has put them on the screen.
    if (window !== top) return
    const seen: string[] = []
    Object.assign(window, { seen })
    let areDrawn = false
    addEventListener('message', ({ data }) => {
      areDrawn ||= data?.type === 'slide:shown'
    })
    const look = () => {
      const picture = document.querySelector<HTMLImageElement>('.first-picture')
      const place = document.querySelector('.stage')?.getBoundingClientRect()
      const isThere =
        place &&
        picture?.naturalWidth &&
        document.elementFromPoint(place.width / 2, place.y + 40) === picture
      const isWhole = isThere && getComputedStyle(picture!).opacity === '1'
      const now = isWhole ? 'picture' : areDrawn ? 'slides' : 'nothing'
      if (document.querySelector('.stage > iframe') && seen.at(-1) !== now)
        seen.push(now)
      requestAnimationFrame(look)
    }
    requestAnimationFrame(look)
  })
  const { page } = await openPage(browser, env, '/robots.txt', { context })
  await page.route(DECK, (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: slidesWith(
        '',
        `<script>drawn().then(() => document.body.append('Slides'))</script>`,
      ),
    }),
  )
  await page.goto(`${TEST_ORIGIN}/@owner/talk-1`)
  const picture = page.locator('.stage > .first-picture')
  const seen = () =>
    page.evaluate(() => (window as unknown as { seen: string[] }).seen)
  await expect.poll(async () => (await seen()).at(-1), POLL).toBe('picture')
  const [over, stage] = [
    await picture.boundingBox(),
    await page.locator('.stage').boundingBox(),
  ]
  expect(over).toEqual(stage)
  drawn.resolve()
  await picture.waitFor({ ...SOON, state: 'hidden' })
  // From the first of it on, there was always it or slides that said they were drawn.
  await expect.poll(async () => (await seen()).at(-1), POLL).toBe('slides')
  const states = await seen()
  expect(states.slice(states.indexOf('picture'))).toEqual(['picture', 'slides'])
  await context.close()
})

test('F53-AC4: Given a cover from another origin, which a page can show but not read, When its slide is pressed, Then the link is followed once, and the title stands where the slides are not there yet', async () => {
  const page = await list('/link/connpass.com/event/1', {
    width: 1280,
    height: 800,
  })
  await page.route(DECK, (route) =>
    route.request().url().endsWith('/cover.svg')
      ? route.fulfill({
          contentType: 'image/svg+xml',
          body: '<svg xmlns="http://www.w3.org/2000/svg" width="480" height="270"/>',
        })
      : undefined,
  )
  let opened = 0
  page.on('request', (request) => {
    if (/\/@[^/]+\/talk-1$/.test(request.url())) opened += 1
  })
  await page.evaluate(async () => {
    const link = document.querySelector<HTMLElement>('a.slide')!
    const cover = new Image()
    cover.src = 'https://any.content.example/cover.svg'
    await cover.decode()
    link.firstElementChild!.appendChild(cover)
    link.click()
  })
  await page.locator('main .slide-page').waitFor()
  await stylesApplied(page)
  const cover = page.locator('.stage > .opened-cover')
  expect(await cover.textContent()).toBe('発表 1')
  expect(opened).toBe(1)
  // Its slides never come: a press shows the frame as it is.
  await cover.click()
  await cover.waitFor(SOON)
  await page.context().close()
})
