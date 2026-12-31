import { drizzle } from 'drizzle-orm/d1'
import { afterAll, beforeEach, expect, test, vi } from 'vitest'
import {
  resetCommunities,
  seedCommunity,
  seedTalkLink,
} from '../communities/test-communities'
import {
  communities,
  relatedLinks,
  translatedWords,
  translationUsage,
} from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import { seedPublic } from '../publication/test-support'
import { readHomeGeneration } from '../site/home-generation-store'
import type { Lang } from '../site/i18n'
import { getPlatformProxy } from '../test-platform'
import { NO_WORDS } from './shown-words'
import { readShownWords } from './words-shared-routes'
import { sweepWords } from './words-store'

const platform = await getPlatformProxy<Env>({ persist: false })
const db = platform.env.DB
const orm = drizzle(db)
await applyMigrations(db)
beforeEach(async () => {
  await resetCommunities(db)
  await orm.delete(translationUsage)
  vi.useRealTimers()
})
afterAll(() => platform.dispose())

const limits = {
  uncheckedSentencesAccepted: true,
  monthlyBudgetUnits: 1000,
  authorMonthlyBudgetUnits: 1000,
  unitsPerMillionChars: 100,
  authorWindowSeconds: 3600,
  authorPagesPerWindow: 100,
  maxSentences: 50,
  maxSentenceChars: 200,
  maxTotalChars: 2000,
}

/** Names as the model writes them here: by a list, or not at all. */
const WRITTEN: Record<string, string> = {
  'しもきた LT ナイト': 'Shimokita LT Night',
  'Shimokita LT Night 春の陣': 'Shimokita LT Night Spring Camp',
  函館: 'Hakodate',
}

type Asked = Readonly<{ name: string; keep: string[] }>
/** What was asked for: names that go at the same time may come in any order. */
const namesOf = (asked: readonly Asked[]) =>
  asked.map(({ name }) => name).sort()
/** Whether pages take covers in the language of their reader, and can turn them back. */
type Covers = { covers: string }

/** Pages of a service whose model answers so, and what it was asked. */
function service(
  answer: (asked: Asked) => unknown = ({ name }) => [WRITTEN[name] ?? ''],
  { covers = 'on', ...overrides }: Partial<typeof limits & Covers> = {},
) {
  const asked: Asked[] = []
  const run = vi.fn(async (_model: string, input: { messages: unknown }) => {
    const [, user] = input.messages as { content: string }[]
    const question = JSON.parse(user!.content) as Asked
    asked.push(question)
    const content = await answer(question)
    return {
      choices: [
        {
          message: {
            content:
              typeof content === 'string' ? content : JSON.stringify(content),
          },
        },
      ],
    }
  })
  const env = {
    ...platform.env,
    AI: { run },
    TRANSLATED_COVER_SHOTS: covers,
    TRANSLATION_LIMITS: { ...limits, ...overrides },
  } as unknown as Env
  /** What a reader is shown, and then what the Worker does once they have it. */
  async function page(
    words: Parameters<typeof readShownWords>[2],
    lang: Lang = 'en',
    /** Another list of the same page. */
    beside: Parameters<typeof readShownWords>[2] = {},
  ) {
    const work: Promise<unknown>[] = []
    const later = (some: () => Promise<unknown>) => void work.push(some())
    const [kept] = await Promise.all([
      readShownWords(env, later, words, lang),
      readShownWords(env, later, beside, lang),
    ])
    return { kept, done: () => Promise.all(work) }
  }
  return { asked, run, page }
}

const community = 'しもきた LT ナイト'
const event = 'しもきた LT ナイト #12'

test('F50-AC307: Given names that nobody has read in English, When two readers come at once, Then both see them as they are, the model is asked once for each, and the next reader has them written', async () => {
  const { page, asked } = service()
  const generation = await readHomeGeneration(db)
  const [first, second] = await Promise.all([
    page({ name: [community, 'Workers Meetup'] }),
    page({ name: [community] }),
  ])
  expect([first.kept, second.kept]).toEqual([NO_WORDS, NO_WORDS])
  await Promise.all([first.done(), second.done()])
  expect(asked).toEqual([{ name: community, keep: ['LT'] }])
  const { kept, done } = await page({ name: [community, 'Workers Meetup'] })
  expect(kept.name).toEqual(new Map([[community, 'Shimokita LT Night']]))
  await done()
  expect(asked).toHaveLength(1)
  // The page that visitors share is made anew, with the names.
  expect(await readHomeGeneration(db)).not.toBe(generation)
})

const named = (id: number, name: string) =>
  seedCommunity(db, {
    id,
    handle: `meetup-${id}`,
    name,
    links: [`https://meetup-${id}.connpass.com/`],
  })

test('F50-AC306: Given events that have the name of their community, When they are asked for with it, or after it, or alone, Then the community is written first, and they have it as it is written, the model only what is left', async () => {
  await named(1, community)
  const spring = community + ' 春の陣'
  const known = new Map([
    [community, 'Shimokita LT Night'],
    [event, 'Shimokita LT Night #12'],
    [spring, 'Shimokita LT Night Spring Camp'],
  ])
  const both = [
    { name: community, keep: ['LT'] },
    { name: 'Shimokita LT Night 春の陣', keep: ['Shimokita LT Night'] },
  ]
  for (const pages of [
    [[event, spring, community]],
    [[community], [event, spring]],
    [[event, spring]],
  ]) {
    const { page, asked } = service()
    for (const name of pages) await (await page({ name })).done()
    expect(asked).toEqual(both)
    const { kept } = await page({ name: [...known.keys()] })
    expect(kept.name).toEqual(known)
    await orm.delete(translatedWords)
  }
})

test('F50-AC306: Given a community that another page is having written, or that the model had nothing for, When a page with its event is read, Then the event waits until the community is written', async () => {
  await named(1, community)
  const slow = Promise.withResolvers<string[]>()
  const first = service(() => slow.promise)
  const under = (await first.page({ name: [community] })).done()
  await vi.waitFor(() => expect(first.run).toHaveBeenCalled())
  const second = service()
  const read = async (name: string[]) => {
    const { kept, done } = await second.page({ name })
    await done()
    return kept.name.get(event)
  }
  await read([event, '函館'])
  expect(second.asked.map(({ name }) => name)).toEqual(['函館'])
  slow.resolve([''])
  await under
  await read([event])
  expect(second.asked).toHaveLength(1)
  vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 60 * 60 * 1000 })
  await read([event])
  expect(second.asked.at(-1)?.name).toBe(community)
  expect(await read([event])).toBe('Shimokita LT Night #12')
})

test('F50-AC306: Given events that were written before there was a page of their community, When the day’s sweep finds one that has the community otherwise, Then that one is written anew, with the community as it is, and the other stays', async () => {
  const spring = community + ' 春の陣'
  const { page } = service(({ name }) => [
    name === event
      ? 'Simokita LT Naito #12'
      : name === spring
        ? 'Shimokita LT Night in Spring'
        : WRITTEN[name],
  ])
  const read = async (...name: string[]) => {
    const { kept, done } = await page({ name })
    await done()
    return Object.fromEntries(kept.name)
  }
  await read(event, spring, '函館')
  await named(1, community)
  await read(community)
  vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 60 * 60 * 1000 })
  const now = Math.floor(Date.now() / 1000)
  expect(await sweepWords(db, now)).toEqual({ deleted: 0, outdated: 1 })
  expect(await sweepWords(db, now)).toEqual({ deleted: 0, outdated: 0 })
  // It is shown as it is until it is written anew.
  const others = {
    [spring]: 'Shimokita LT Night in Spring',
    函館: 'Hakodate',
  }
  expect(await read(event, spring, '函館')).toEqual({
    ...others,
    [event]: 'Simokita LT Naito #12',
  })
  expect(await read(event, spring, '函館')).toEqual({
    ...others,
    [event]: 'Shimokita LT Night #12',
  })
  expect(await sweepWords(db, now)).toEqual({ deleted: 0, outdated: 0 })
})

test('F50-AC306: Given a name of a gathering that is a part of another, When both are asked for, Then the other is not made of it: it is no community', async () => {
  const { page, asked } = service(() => ['Morning'])
  await (await page({ name: ['朝活', '朝活の会'] })).done()
  await (await page({ name: ['朝活の夜'] })).done()
  expect(namesOf(asked)).toEqual(['朝活', '朝活の会', '朝活の夜'].sort())
})

test('F50-AC307: Given several names, one of which the model fails for, When they are asked for, Then each is asked for by itself, and the others are kept', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  const { page, asked } = service(({ name }) => {
    if (name === community) throw new Error('away')
    return [WRITTEN[name]]
  })
  const read = { name: [community, '函館'] }
  await (await page(read)).done()
  expect(namesOf(asked)).toEqual([community, '函館'].sort())
  expect((await page(read)).kept.name).toEqual(new Map([['函館', 'Hakodate']]))
})

test('F50-AC307: Given a list of names of which the first were asked for in vain just now, When it is read again, Then the others are asked for', async () => {
  const names = Array.from({ length: 25 }, (_, n) => `夜の会 ${n}`)
  const { page, asked } = service(() => [''])
  await (await page({ name: names })).done()
  expect(asked).toHaveLength(20)
  await (await page({ name: names })).done()
  expect(namesOf(asked)).toEqual([...names].sort())
  await (await page({ name: names })).done()
  expect(asked).toHaveLength(25)
})

test('F50-AC307: Given a page with two lists of names, When it is read, Then they are asked for 5 at a time and 20 in all, and the rest after the next page', async () => {
  const [some, others] = ['朝の会', '夜の会'].map((name) => ({
    name: Array.from({ length: 13 }, (_, n) => `${name} ${n}`),
  }))
  let [active, most] = [0, 0]
  const { page, asked } = service(async () => {
    most = Math.max(most, ++active)
    await orm.$count(translatedWords)
    active -= 1
    return ['']
  })
  await (await page(some!, 'en', others)).done()
  expect([asked.length, most]).toEqual([20, 5])
  await (await page(some!, 'en', others)).done()
  expect(namesOf(asked)).toEqual([...some!.name, ...others!.name].sort())
})

test('F50-AC306, F50-AC307: Given a page with its events on one list and their community on the next, When it is read, Then both are written after it, the community once', async () => {
  await named(1, community)
  const { page, asked } = service()
  const beside = { name: [community] }
  await (await page({ name: [event] }, 'en', beside)).done()
  expect(namesOf(asked)).toEqual([community])
  const { kept } = await page({ name: [event, community] })
  expect(kept.name.get(event)).toBe('Shimokita LT Night #12')
})

test.each([
  ['on a Japanese page', 'ja', {}],
  ['while translation is off', 'en', { maxSentences: 0 }],
  ['where no page can turn them back', 'en', { covers: '' }],
] as const)(
  'F50-AC306, F50-AC312: Given names %s, When they are read, Then nothing is looked up or asked for',
  async (_, lang, setting) => {
    const { page, run } = service(undefined, setting)
    const { kept, done } = await page({ name: [community, 'Meetup'] }, lang)
    expect(kept).toBe(NO_WORDS)
    await done()
    expect(run).not.toHaveBeenCalled()
    expect(await orm.$count(translatedWords)).toBe(0)
  },
)

test.each<[string, () => unknown]>([
  [
    'cannot be reached',
    () => {
      throw new Error('away')
    },
  ],
  ['answers with something else', () => 'Sure! Here it is.'],
  ['leaves the name in Japanese', () => [community]],
])(
  'F50-AC307: Given a model that %s, When a name is asked for, Then the page has it as it is, and it is asked for again an hour later',
  async (_, answer) => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const { page, run } = service(answer)
    const read = async () => {
      const { kept, done } = await page({ name: [community] })
      await done()
      return kept.name.size
    }
    expect(await read()).toBe(0)
    expect(await read()).toBe(0)
    expect(run).toHaveBeenCalledTimes(1)
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 60 * 60 * 1000 })
    expect(await read()).toBe(0)
    expect(run).toHaveBeenCalledTimes(2)
  },
)

test('F50-AC306: Given a name that was written by an earlier instruction, When it is read, Then it is shown so until it is written anew', async () => {
  const { page, run } = service()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  const away = service(() => {
    throw new Error('away')
  })
  await orm.insert(translatedWords).values({
    words: community,
    kind: 'name',
    target_lang: 'en',
    translated: 'Shimokita Night of LT',
    version: 'earlier',
    asked_at: 1,
  })
  const read = async (service: Pick<typeof away, 'page'>) => {
    const { kept, done } = await service.page({ name: [community] })
    await done()
    return kept.name.get(community)
  }
  // It is still to be written anew where the model could not be reached for it.
  expect(await read(away)).toBe('Shimokita Night of LT')
  expect(await read(away)).toBe('Shimokita Night of LT')
  expect(away.run).toHaveBeenCalledTimes(1)
  vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 60 * 60 * 1000 })
  expect(await read({ page })).toBe('Shimokita Night of LT')
  expect(await read({ page })).toBe('Shimokita LT Night')
  expect(run).toHaveBeenCalledTimes(1)
})

test('F50-AC309: Given what two communities say of themselves, one in English, When it is read in English, Then the other is translated, and kept as it is where the model says that it is English', async () => {
  const line = (source: string, texts: string[]) =>
    JSON.stringify({ page: 1, source, texts }) + '\n'
  const about = 'スライドを作る人の集まり。\n\n毎月、函館で会います。'
  const lines = ['People who make slides.', 'We meet monthly in Hakodate.']
  const { page, run } = service(() => line('ja', lines))
  const read = { text: [about, 'We meet in Kobe.'] }
  const generation = await readHomeGeneration(db)
  await (await page(read)).done()
  expect(run).toHaveBeenCalledTimes(1)
  const { kept } = await page(read)
  expect(kept.text).toEqual(new Map([[about, lines.join('\n\n')]]))
  // The page that visitors share has no such text.
  expect(await readHomeGeneration(db)).toBe(generation)
  const mixed = service(() => line('en', []))
  const text = ['HTML で LT']
  await (await mixed.page({ text })).done()
  const again = await mixed.page({ text })
  expect(again.kept.text.get('HTML で LT')).toBe('HTML で LT')
  await again.done()
  expect(mixed.run).toHaveBeenCalledTimes(1)
})

test('F50-AC311: Given an allowance for one more translation, When names are asked for, Then it is theirs and no author’s that is used, and none is asked for past it', async () => {
  const { page, run } = service(undefined, { authorPagesPerWindow: 1 })
  await (await page({ name: ['函館'] })).done()
  await (await page({ name: [community] })).done()
  expect(run).toHaveBeenCalledTimes(1)
  const used = await orm.select().from(translationUsage)
  expect(used).toMatchObject([{ owner_user_id: 'names', chars: 100 }])
})

test('F50-AC310: Given names and texts that are kept, When their events and communities are gone or are called something else, Then they go once they are a day old, and those still in use stay', async () => {
  const { page } = service()
  await seedPublic(db, 'talk', 1, 'Talk')
  await seedTalkLink(db, {
    deckId: 'talk',
    url: 'https://meetup.connpass.com/event/1/',
    title: event,
  })
  const links = ['https://meetup.connpass.com/']
  await seedCommunity(db, { id: 1, handle: 'meetup', links })
  const about = 'スライドを作る人の集まり'
  await orm.update(communities).set({ name: community, description: about })
  await orm.insert(translatedWords).values(
    // One is a name that is still in use, and no longer what a community says.
    [about, event].map((words) => ({
      words,
      kind: 'text' as const,
      target_lang: 'en',
      translated: 'People who make slides',
      version: 'texts',
      asked_at: Math.floor(Date.now() / 1000),
    })),
  )
  await (await page({ name: [event, community, '函館'] })).done()
  const names = async () =>
    (await orm.select().from(translatedWords)).map(({ words }) => words).sort()
  const now = Math.floor(Date.now() / 1000)
  await sweepWords(db, now)
  expect(await names()).toHaveLength(5)
  const tomorrow = now + 25 * 60 * 60
  expect(await sweepWords(db, tomorrow)).toMatchObject({ deleted: 2 })
  expect(await names()).toEqual([event, community, about].sort())
  await orm.update(communities).set({ name: 'Shimokita', description: '' })
  await orm.update(relatedLinks).set({ title: null })
  expect(await sweepWords(db, tomorrow)).toMatchObject({ deleted: 3 })
})
