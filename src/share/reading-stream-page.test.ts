import { createRoot } from '@barefootjs/client'
import { isValidElement } from 'hono/jsx'
import { DomUtils, parseDocument } from 'htmlparser2'
import { afterEach, expect, test, vi } from 'vitest'
import { ViewerTranslation } from '../../components/ViewerTranslation'
import server from '../app/routes'
import { applyMigrations } from '../db/test-migrations'
import {
  seedPublic,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'
import { getPlatformProxy } from '../test-platform'
import { ASSETS_DIRECTORY, resolvedWorker } from '../test-worker-config'
import { reader } from './test-reading-stream'
import { READING_TRANSLATION_REQUEST_EVENT } from './viewer-translation-events'

const mount = vi.hoisted(() => vi.fn<(callback: () => void) => void>())
vi.mock('@barefootjs/client', async (original) => ({
  ...(await original<typeof import('@barefootjs/client')>()),
  onMount: mount,
}))
afterEach(() => {
  mount.mockClear()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

async function render(value: string) {
  const worker = await resolvedWorker('production')
  const platform = await getPlatformProxy<Env>({
    persist: false,
    assetsDirectory: ASSETS_DIRECTORY.production,
    worker: {
      ...worker,
      env: { ...worker.env, TRANSLATION_STREAM: { type: 'text', value } },
    },
  })
  try {
    const env: Env = {
      ...testEnv(platform.env),
      TRANSLATION_LIMITS: {
        uncheckedSentencesAccepted: true,
        monthlyBudgetUnits: 1000,
        authorMonthlyBudgetUnits: 1000,
        unitsPerMillionChars: 100,
        authorWindowSeconds: 3600,
        authorPagesPerWindow: 100,
        maxSentences: 5,
        maxSentenceChars: 20,
        maxTotalChars: 40,
      },
    }
    await applyMigrations(env.DB)
    await signIn(env)
    await seedPublic(env.DB, 'talk', 1, '日本語の発表')
    const request = new Request(TEST_ORIGIN + '/@owner/talk?lang=en')
    const response = await server.fetch(request, env)
    expect(response.status).toBe(200)
    return parseDocument(await response.text()).children
  } finally {
    await platform.dispose()
  }
}

test.each([
  { prefix: 'F50-AC194:', value: 'on', hold: false },
  { prefix: '', value: '', hold: true },
])(
  '$prefix Given stream flag "$value", When vertical reading opens and resumes, Then only legacy frames have a translation hold',
  async ({ value, hold }) => {
    const nodes = await render(value)
    const reading = DomUtils.findOne(
      (n) => n.attribs.class === 'viewer-reading',
      nodes,
    )
    const mark = DomUtils.findOne(
      (n) => 'data-translation-mark' in n.attribs,
      nodes,
    )
    if (!reading || !mark) throw new Error('Missing viewer controls')
    expect(JSON.parse(reading.attribs['bf-p']).translationExpected).toBe(hold)
    const props = JSON.parse(mark.attribs['bf-p'])
    expect(props.expected).toBe(true)

    const { boxes, column, controls } = reader()
    controls.dispose()
    vi.stubGlobal(
      'document',
      Object.assign(new EventTarget(), {
        documentElement: { classList: { contains: () => false } },
      }),
    )
    const main = Object.assign(new EventTarget(), {
      dataset: { origin: 'https://deck.example' },
      hasAttribute: () => hold,
      toggleAttribute: vi.fn(),
    })
    const viewer = Object.assign(new EventTarget(), {
      querySelectorAll: () => [],
      querySelector(selector: string) {
        if (selector === 'iframe#deck[data-share]') return main
        if (selector === '.reading-pages') return column
        return selector.startsWith('.reading-screen') ? column : null
      },
    })
    const { tree, dispose } = createRoot((dispose) => ({
      tree: ViewerTranslation(props),
      dispose,
    }))
    if (!isValidElement(tree)) throw new Error('Missing notice')
    tree.props.ref({ closest: () => viewer })
    mount.mock.lastCall![0]()
    for (const kind of ['original', 'auto']) {
      const type = READING_TRANSLATION_REQUEST_EVENT
      viewer.dispatchEvent(new CustomEvent(type, { detail: { kind } }))
    }
    const { setAttribute } = boxes[0].firstElementChild
    expect(boxes[0].post.mock.lastCall![0].type).toBe('slide:page-request')
    if (hold)
      expect(setAttribute).toHaveBeenCalledWith('data-translation-hold', '')
    else expect(setAttribute).not.toHaveBeenCalled()
    dispose()
  },
)
