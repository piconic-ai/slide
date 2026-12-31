import { routeOf } from '@/zero/shared'
import { eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { afterAll, beforeAll, expect, test, vi } from 'vitest'
import { getPlatformProxy } from '../test-platform'
import server from '../app/routes'
import { externalTalks } from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import { viewerAuthorIn } from '../share/test-viewer-author'
import {
  OWNER_ID,
  TEST_ORIGIN,
  signIn,
  testEnv,
} from '../publication/test-support'
import * as discovery from './external-oembed-client'
import { coloursOf } from '../decks/slide-colours'
import { addExternalTalk } from './external-talk-store'
import { seedCommunity } from './test-communities'

const platform = await getPlatformProxy<Env>({ persist: false })
const env = testEnv(platform.env)
const url = 'https://talks.openwebconf.org/presentation/'
const frame = 'https://players.openwebconf.org/presentation/'
const get = (path: string) => server.fetch(new Request(TEST_ORIGIN + path), env)

beforeAll(async () => {
  await applyMigrations(env.DB)
  await signIn(env)
  await seedCommunity(env.DB, {
    id: 1,
    handle: 'conf',
    links: ['https://events.openwebconf.org/'],
  })
})
afterAll(() => platform.dispose())

test('F46-AC30 F46-AC31: Given a published external HTML talk, When its player is opened, Then discovery starts on demand and a hidden row cannot be opened', async () => {
  vi.stubEnv('NODE_ENV', 'production')
  const resolve = vi
    .spyOn(discovery, 'discoverExternalPlayer')
    .mockResolvedValue({ sourceUrl: url, playerUrl: frame })
  try {
    const talk = await addExternalTalk(env.DB, {
      communityId: 1,
      addedBy: OWNER_ID,
      now: 1,
      meetingUrl: 'https://events.openwebconf.org/2026',
      url,
      title: 'Custom deck',
      presenter: '',
      playerUrl: null,
    })
    if (talk.kind !== 'added') throw new Error('Could not list fixture')
    const path = routeOf('GET /embed/external-talk/:id', {
      params: { id: String(talk.id) },
    })
    const list = await get('/link/events.openwebconf.org/2026')
    expect(await list.text()).toContain(
      'href="/view/talks.openwebconf.org/presentation"',
    )
    expect(resolve).not.toHaveBeenCalled()
    const player = await get(path)
    expect(player.status).toBe(200)
    expect(player.headers.get('X-Frame-Options')).toBe('SAMEORIGIN')
    expect(player.headers.get('Content-Security-Policy')).toContain(
      "frame-ancestors 'self'",
    )
    expect(await player.text()).toContain('src="' + frame + '"')
    expect(resolve).toHaveBeenCalledWith(url, [
      env.PUBLIC_ORIGIN,
      env.CONTENT_ORIGIN,
      env.OPERATOR_ORIGIN,
    ])
    resolve.mockResolvedValue({ sourceUrl: url, playerUrl: null })
    const simple = await get(path)
    expect(await simple.text()).toContain('src="' + url + '"')
    await drizzle(env.DB)
      .update(externalTalks)
      .set({ hidden_at: 2 })
      .where(eq(externalTalks.id, talk.id))
    expect((await get(path)).status).toBe(404)
    expect(
      (
        await get(
          routeOf('GET /embed/external-talk/:id', {
            params: { id: '99999999999999999999' },
          }),
        )
      ).status,
    ).toBe(404)
    expect(resolve).toHaveBeenCalledTimes(2)
  } finally {
    resolve.mockRestore()
    vi.unstubAllEnvs()
  }
})

test('F46-AC14: Given a Speaker Deck listing without a player, When opened, Then the official endpoint resolves its player on demand', async () => {
  const slide = 'https://speakerdeck.com/person/my-talk'
  const player =
    'https://speakerdeck.com/player/0123456789abcdef0123456789abcdef'
  const meetingUrl = 'https://events.openwebconf.org/2027'
  const talk = await addExternalTalk(env.DB, {
    communityId: 1,
    addedBy: OWNER_ID,
    now: 1,
    meetingUrl,
    url: slide,
    title: 'Speaker Deck test',
    presenter: '',
    playerUrl: null,
  })
  if (talk.kind !== 'added') throw new Error('Could not list fixture')
  const path = routeOf('GET /embed/external-talk/:id', {
    params: { id: String(talk.id) },
  })
  const provider = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
    Response.json({
      type: 'rich',
      html: `<iframe src="${player}"></iframe>`,
    }),
  )
  try {
    expect(
      await (await get('/link/events.openwebconf.org/2027')).text(),
    ).toContain('href="/view/speakerdeck.com/person/my-talk"')
    expect(provider).not.toHaveBeenCalled()
    const response = await get(path)
    expect(response.status).toBe(302)
    expect(response.headers.get('Location')).toBe(player)
    const request = new Request(...provider.mock.calls[0]!)
    const endpoint = new URL(request.url)
    expect(endpoint.origin + endpoint.pathname).toBe(
      'https://speakerdeck.com/oembed.json',
    )
    expect(endpoint.searchParams.get('url')).toBe(slide)
    expect(request.redirect).toBe('manual')
    provider.mockResolvedValueOnce(
      Response.json({
        type: 'rich',
        html: '<iframe src="https://other.example/player"></iframe>',
      }),
    )
    const unavailable = await get(path)
    expect(unavailable.status).toBe(200)
    const html = await unavailable.text()
    expect(html).not.toContain('<iframe')
    expect(html).toContain('href="' + slide + '"')
    provider.mockRejectedValueOnce(new Error('provider unavailable'))
    expect((await get(path)).status).toBe(200)
    await drizzle(env.DB)
      .update(externalTalks)
      .set({ hidden_at: 2 })
      .where(eq(externalTalks.id, talk.id))
    expect((await get(path)).status).toBe(404)
    expect(provider).toHaveBeenCalledTimes(3)
  } finally {
    provider.mockRestore()
  }
})

test('F47-AC65, F50-AC3, F50-AC315, F52-AC4, F53-AC17: Given an external talk and translation switched on, When its viewer is opened in Japanese and in English, Then the page has the colours of its address, the presenter’s name without a link, the meeting under it and no marks but the note, no translation mark and no way back to an original language', async () => {
  const bindings = {
    ...env,
    TRANSLATION_LIMITS: {
      uncheckedSentencesAccepted: true,
      monthlyBudgetUnits: 1000,
      authorMonthlyBudgetUnits: 1000,
      unitsPerMillionChars: 100,
      authorWindowSeconds: 3600,
      authorPagesPerWindow: 100,
      maxSentences: 50,
      maxSentenceChars: 200,
      maxTotalChars: 2000,
    },
  } satisfies Env
  const path = '/view/talks.openwebconf.org/external-keynote'
  const talk = await addExternalTalk(env.DB, {
    communityId: 1,
    addedBy: OWNER_ID,
    now: 1,
    meetingUrl: 'https://events.openwebconf.org/2026',
    url: 'https://talks.openwebconf.org/external-keynote',
    title: 'External keynote',
    presenter: 'Hanako Yamada',
    playerUrl: null,
  })
  if (talk.kind !== 'added') throw new Error('Could not list fixture')
  for (const lang of ['ja', 'en']) {
    const change = await server.fetch(
      new Request(
        TEST_ORIGIN + '/view?to=' + encodeURIComponent(path) + '&lang=' + lang,
      ),
      bindings,
    )
    expect(change.headers.get('Location')).toBe(path)
    const cookie = change.headers.get('Set-Cookie')?.split(';')[0]
    if (!cookie) throw new Error('Missing language cookie')
    // From a list, whose page stays until this one has its title (F53-AC17).
    const headers = { Cookie: cookie, 'Sec-Fetch-Site': 'same-origin' }
    const response = await server.fetch(
      new Request(TEST_ORIGIN + path, { headers }),
      bindings,
    )
    expect(response.status).toBe(200)
    const html = await response.text()
    expect(html).toContain(`<html lang="${lang}"`)
    expect(html.split('<body')[0]).toContain(
      '<link rel="expect" href="#slide-title" blocking="render"/>',
    )
    expect(html).toContain('id="slide-title"><h1>External keynote</h1>')
    const its = coloursOf('https://talks.openwebconf.org/external-keynote')
    expect(html).toContain(`<body data-colours="${its}">`)
    const presenter = viewerAuthorIn(html)
    expect(presenter).toContain('<span>Hanako Yamada</span>')
    // The meeting is the one link there. Its page has no heading yet (F45-AC64).
    expect(presenter.match(/<a\b[^>]*>/g)).toEqual([
      '<a class="author-event" href="/link/events.openwebconf.org/2026" title="events.openwebconf.org">',
    ])
    expect(html).toContain('sticky-trigger')
    expect(html).not.toContain('share-menu')
    expect(html).not.toContain('class="action-menu more-menu"')
    // The switch in the header is for the covers under the slides (F50-AC302).
    const [, main] = html.split('<main')
    for (const marker of [
      'data-translation-mark',
      '自動翻訳',
      '原文を表示',
      'Auto-translated from Japanese',
      'Automatic translation',
      'Show original',
    ]) {
      expect(main).not.toContain(marker)
    }
  }
})
