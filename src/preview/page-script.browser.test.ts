import { openTestBrowser } from '../test-open-browser'
import { drizzle } from 'drizzle-orm/d1'
import { afterAll, beforeAll, expect, test } from 'vitest'
import {
  chromium,
  firefox,
  webkit,
  type Browser,
  type BrowserContext,
  type Frame,
  type Locator,
  type Page,
  type Route,
} from 'playwright'
import { getPlatformProxy } from '../test-platform'
import server from '../app/routes'
import { uploadFiles } from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import { scriptHashSource } from '../pages/script'
import {
  seedPublic,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'

/** The browser engine, chosen with BROWSER (chromium, webkit or firefox). */
const engineName = process.env.BROWSER ?? 'chromium'
const engine = { chromium, webkit, firefox }[engineName]
if (!engine) throw new Error(`Unknown BROWSER: ${engineName}`)

const platform = await getPlatformProxy<Env>({ persist: false })
const db = platform.env.DB
const orm = drizzle(db)
const open_ = { limit: async () => ({ success: true }) }
const env = {
  ...testEnv(platform.env),
  CONTENT_ORIGIN: 'https://content.example',
  VIEWER_RATE_LIMITER: open_,
  CONTENT_RATE_LIMITER: open_,
} as unknown as Env

/**
 * The author's own script: it wraps history.pushState itself, as some
 * slide tools do, and turns pages both ways a tool may.
 */
const AUTHOR_SCRIPT = `
const own = history.pushState
let wrapped = 0
history.pushState = function (...args) {
  wrapped++
  return own.apply(this, args)
}
addEventListener('DOMContentLoaded', () => {
  const said = document.querySelector('#said')
  said.textContent = 'ready'
  document.querySelector('#push').addEventListener('click', () => {
    history.pushState(null, '', '#2')
    said.textContent = 'pushed ' + wrapped
  })
  document.querySelector('#hash').addEventListener('click', () => {
    location.hash = '#4'
  })
})
`
/**
 * Turns pages as peitho's viewer does: the page goes into the query
 * (`?slide=5`) by history.replaceState, and the fragment it was opened
 * with stays.
 */
const QUERY_SCRIPT = `
addEventListener('DOMContentLoaded', () => {
  const said = document.querySelector('#said')
  said.textContent = 'ready'
  const turn = (page) => {
    const url = new URL(location.href)
    url.searchParams.set('slide', String(page))
    history.replaceState(null, '', url.pathname + url.search + url.hash)
  }
  document.querySelector('#push').addEventListener('click', () => turn(5))
  document.querySelector('#hash').addEventListener('click', () => turn(1))
  document.querySelector('#odd').addEventListener('click', () => turn('abc'))
})
`
// The slides' buttons are pressed by an event in the frame: a click by its
// position may land while the viewer still lays the frame out.
// Japanese text shows the page is still read as UTF-8 with the script
// before its charset declaration.
const BODY = `<body><h1 id="title">発表のスライド</h1><p id="said"></p><button id="push">2</button><button id="hash">3</button></body>`

const policy = (content: string) =>
  `<meta http-equiv="Content-Security-Policy" content="${content}">`

/** Slides of one page and their files, by the policy they declare. */
async function decks(): Promise<Record<string, Record<string, string>>> {
  const authorHash = await scriptHashSource(AUTHOR_SCRIPT)
  const inline = `<script>${AUTHOR_SCRIPT}</script>`
  const page = (head: string) =>
    `<!doctype html><html><head><meta charset="utf-8">${head}<title>t</title></head>${BODY}</html>`
  return {
    // The policy of the slides that showed the problem (sanpo).
    unsafe: {
      'index.html': page(
        policy(
          "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'",
        ) + inline,
      ),
    },
    self: {
      'index.html': page(
        policy("script-src 'self'") + '<script src="/deck.js"></script>',
      ),
      'deck.js': AUTHOR_SCRIPT,
    },
    hashed: { 'index.html': page(policy(`script-src ${authorHash}`) + inline) },
    // A nonce and strict-dynamic: neither the page script's hash nor
    // 'unsafe-inline' would let it run after this policy.
    nonce: {
      'index.html': page(
        policy(
          "default-src 'none'; script-src 'nonce-n0nce' 'strict-dynamic'",
        ) + `<script nonce="n0nce">${AUTHOR_SCRIPT}</script>`,
      ),
    },
    open: { 'index.html': page(inline) },
    signature: {
      'index.html': `<!doctype html><head><script>
        addEventListener('keydown', event => {
          if (event.key === 'ArrowRight') document.body.textContent = 'Second page'
        })
      </script></head><body>First page</body>`,
    },
    'signature-images': {
      'index.html': `<!doctype html><body><img id="shot" width="16" height="16"
        src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg'%3E%3Crect width='16' height='16' fill='red'/%3E%3C/svg%3E">
        <script>
          const shot = document.querySelector('#shot')
          addEventListener('keydown', event => {
            if (event.key === 'ArrowRight') shot.src = shot.src.replace('red', 'blue')
          })
        </script></body>`,
    },
    'signature-long-images': {
      'index.html': `<!doctype html><body><img id="shot" width="16" height="16"
        src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg'%3E%3C!--${'a'.repeat(200)}--%3E%3Crect width='16' height='16' fill='red'/%3E%3C!--${'b'.repeat(200)}--%3E%3C/svg%3E">
        <script>
          const shot = document.querySelector('#shot')
          addEventListener('keydown', event => {
            if (event.key === 'ArrowRight') shot.src = shot.src.replace('red', 'tan')
          })
        </script></body>`,
    },
    marp: {
      'index.html': `<!doctype html><meta charset="utf-8">
        <svg data-marpit-svg viewBox="0 0 1280 720"><foreignObject width="1280" height="720">
          <section id="1"><h1>一ページ目</h1></section></foreignObject></svg>
        <svg data-marpit-svg viewBox="0 0 1280 720"><foreignObject width="1280" height="720">
          <section id="2"><h1>二ページ目</h1><p>本文と <b>強調</b> と 2026</p>
            <pre><code>const 変数 = 1</code></pre><p translate="no">固有の名前</p>
            <p class="notranslate">訳さない印</p><aside class="notes">発表者のメモ</aside>
            <kbd>押す鍵</kbd><p style="display:none">隠れた文</p>
            <svg viewBox="0 0 10 10"><text>図の文字</text></svg><p> </p><p>42</p></section></foreignObject></svg>
        <svg data-marpit-svg viewBox="0 0 1280 720"><foreignObject width="1280" height="720">
          <section id="3"><h1>三ページ目</h1></section></foreignObject></svg>`,
    },
    // Hand-written slides that show only the page named by the fragment.
    sections: {
      'index.html': `<!doctype html><meta charset="utf-8">
        <style>section{display:none}section:target{display:block}</style>
        <section id="1"><h1>一ページ目</h1></section>
        <section id="2"><h1>二ページ目</h1><p style="display:none">隠れた文</p></section>
        <section id="3"><h1>三ページ目</h1><p>本文と <b>強調</b></p>
          <div style="display:none"><p>隠れた段</p></div></section>`,
    },
    slidev: {
      'index.html': `<!doctype html><html><head><meta property="slidev:version" content="1"></head><body>
        <div class="slidev-page" data-slidev-no="1"><div><span>1</span><span> / 100</span></div></div>
        <div class="slidev-page" data-slidev-no="2"></div>
        <div class="slidev-page" data-slidev-no="3"></div>
        <div><span>1</span><span> / 3</span></div>
      </body></html>`,
    },
    // Loads the page script from its file too, and has no policy.
    loading: {
      'index.html': page('<script src="/_preview/pages.js"></script>' + inline),
    },
    // Spells the page in the query, as peitho does.
    query: {
      'index.html': page(`<script>${QUERY_SCRIPT}</script>`).replace(
        '</body>',
        '<button id="odd">odd</button></body>',
      ),
    },
    // Hand-written slides that only name tools, in the title and the text:
    // a name is no sign of a tool (F03-AC196).
    named: {
      'index.html': page(inline)
        .replace('<title>t</title>', '<title>reveal.js 入門</title>')
        .replace(
          '発表のスライド',
          'reveal.js・Slidev・suraido.js で作るスライド',
        ),
    },
    // Hand-written slides with one of suraido.js's two signs and not the
    // other: the theme's custom properties only, or the scale written to the
    // root only. Neither is suraido.js, so the fragment is read from 1 as
    // usual (F03-AC195).
    'suraido-css': {
      'index.html': page(
        '<style>:root{--suraido-fg:#111;--suraido-bg:#fff}</style>' + inline,
      ),
    },
    'suraido-scale': {
      'index.html': page(
        `<script>document.documentElement.style.setProperty('--suraido-scale', '1')</script>` +
          inline,
      ),
    },
    // An inline script its own policy refuses: violations are seen.
    refused: {
      'index.html': page(policy("script-src 'self'") + '<script>1</script>'),
    },
  }
}

/** Stores a version's files, as a finished upload would. */
async function store(id: string, files: Record<string, string>) {
  for (const [index, [path, body]] of Object.entries(files).entries()) {
    const key = `${id}/${index}/lease`
    await platform.env.UPLOADS.put(key, body)
    await orm.insert(uploadFiles).values({
      deployment_id: id,
      id: String(index),
      path,
      size: body.length,
      sha256: String(index).padStart(64, 'a'),
      media_type: path.endsWith('.js')
        ? 'text/javascript'
        : 'text/html; charset=utf-8',
      object_key: key,
    })
  }
}

let browser: Browser
beforeAll(async () => {
  await applyMigrations(db)
  // The author's account, whose handle the share URLs name.
  await signIn(env)
  for (const [index, [slug, files]] of Object.entries(await decks()).entries())
    await store(await seedPublic(db, slug, index + 1, slug), files)
  browser = await openTestBrowser(engine)
})
afterAll(async () => {
  await browser?.close()
  await platform.dispose()
})

const isServed = (url: URL) =>
  url.hostname === 'slide.example' || url.hostname.endsWith('.content.example')

/** Answers browser requests with the Worker, as Cloudflare would. */
async function serve(route: Route) {
  const request = route.request()
  const url = new URL(request.url())
  if (!isServed(url)) return route.abort()
  const headers = await request.allHeaders()
  if (
    request.method() === 'GET' &&
    new URL(request.url()).pathname.startsWith('/components/')
  )
    delete headers.origin
  // Chromium adds Sec-Fetch-Dest after interception; the frame's
  // navigation is given the value it sends on the network.
  if (request.isNavigationRequest() && request.frame().parentFrame())
    headers['sec-fetch-dest'] ??= 'iframe'
  const response = await server.fetch(
    new Request(url, { method: request.method(), headers, redirect: 'manual' }),
    env,
  )
  await route.fulfill({
    status: response.status,
    headers: Object.fromEntries(response.headers),
    body: Buffer.from(await response.arrayBuffer()),
  })
}

// Records the policy violations of every document, before its own scripts.
const WATCH_VIOLATIONS = `
window.__violations = []
document.addEventListener('securitypolicyviolation', (event) =>
  window.__violations.push(event.violatedDirective + ' ' + event.blockedURI),
)`

async function withPage(use: (page: Page, logged: string[]) => Promise<void>) {
  const context: BrowserContext = await browser.newContext()
  try {
    await context.addInitScript(WATCH_VIOLATIONS)
    await context.route('**/*', serve)
    const page = await context.newPage()
    const logged: string[] = []
    page.on('console', (message) => logged.push(message.text()))
    await use(page, logged)
  } finally {
    await context.close()
  }
}

/** The slides' frame, once it has loaded. */
async function deckFrame(page: Page): Promise<Frame> {
  await expect
    .poll(() =>
      page.frames().find((frame) => frame.url().includes('.content.example')),
    )
    .toBeDefined()
  return page
    .frames()
    .find((frame) => frame.url().includes('.content.example'))!
}

/**
 * Opens the slides at their page 3 and waits until the viewer has heard
 * of it from them: the viewer is then listening, and its frame in place.
 */
async function openAtThree(page: Page, slug: string) {
  await page.goto(`${TEST_ORIGIN}/@owner/${slug}/3`)
  const frame = await deckFrame(page)
  const deck = page.frameLocator('iframe#deck')
  await expect.poll(() => deck.locator('#said').textContent()).toBe('ready')
  await expect
    .poll(() => page.locator('#viewer-page-url').inputValue())
    .toBe(`${TEST_ORIGIN}/@owner/${slug}/3`)
  return { frame, deck }
}

const violations = (frame: Frame) =>
  frame.evaluate(
    () => (window as unknown as { __violations: string[] }).__violations,
  )

const CSP_MESSAGE = /Content.Security.Policy|Refused to/i

async function askForText(page: Page, ids: string[]) {
  await page.goto(`${TEST_ORIGIN}/@owner/marp/2`)
  const frame = await deckFrame(page)
  const origin = new URL(frame.url()).origin
  return page.evaluate(
    ({ origin, ids }) =>
      new Promise<unknown[]>((resolve) => {
        const deck =
          document.querySelector<HTMLIFrameElement>(
            'iframe#deck',
          )?.contentWindow
        if (!deck) throw new Error('Missing deck frame')
        const replies: unknown[] = []
        const receive = (event: MessageEvent) => {
          if (event.source !== deck || event.origin !== origin) return
          if (event.data?.type === 'slide:page' && event.data.page === 2) {
            for (const id of ids)
              deck.postMessage({ type: 'slide:text-request', id }, origin)
            removeEventListener('message', receive)
          }
        }
        const collect = (event: MessageEvent) => {
          if (
            event.source !== deck ||
            event.origin !== origin ||
            event.data?.type !== 'slide:text'
          )
            return
          replies.push(event.data)
          if (event.data.id === 'ask-1') {
            removeEventListener('message', collect)
            resolve(replies)
          }
        }
        addEventListener('message', collect)
        addEventListener('message', receive)
        deck.postMessage({ type: 'slide:page-request' }, origin)
      }),
    { origin, ids },
  )
}

test('F49-AC49: Given a slide that shows another text after the next page is asked, When the viewer asks for the signature before and after the turn, Then the two signatures differ and each answer carries the id of its request', async () => {
  await withPage(async (page) => {
    await page.goto(`${TEST_ORIGIN}/@owner/signature`)
    const frame = await deckFrame(page)
    await expect
      .poll(() => frame.locator('body').innerText())
      .toBe('First page')
    const replies = await signaturesAcrossTurn(page, frame)
    expect(replies.map((reply) => reply.id)).toEqual([0, 1, 2147483647])
    const [first, repeat, next] = replies
    expect(first.signature).toMatch(/^[a-z0-9]+:0$/)
    expect(repeat.signature).toBe(first.signature)
    expect(next.signature).toMatch(/^[a-z0-9]+:0$/)
    expect(next.signature).not.toBe(first.signature)
  })
})

test('F49-AC49: Given a slide whose pages differ only by the image shown, When the viewer asks for the signature before and after the turn, Then the two signatures differ', async () => {
  await withPage(async (page) => {
    await page.goto(`${TEST_ORIGIN}/@owner/signature-images`)
    const frame = await deckFrame(page)
    await frame.locator('#shot').waitFor({ state: 'visible' })
    const [first, , next] = await signaturesAcrossTurn(page, frame)
    expect(next.signature).not.toBe(first.signature)
  })
})

test('F49-AC49: Given two pages whose images are long data URLs that differ only in the middle, When the viewer asks for the signature before and after the turn, Then the two signatures differ', async () => {
  await withPage(async (page) => {
    await page.goto(`${TEST_ORIGIN}/@owner/signature-long-images`)
    const frame = await deckFrame(page)
    await frame.locator('#shot').waitFor({ state: 'visible' })
    const [first, , next] = await signaturesAcrossTurn(page, frame)
    expect(next.signature).not.toBe(first.signature)
  })
})

function signaturesAcrossTurn(page: Page, frame: Frame) {
  return page.evaluate(
    (origin) =>
      new Promise<{ id: number; signature: string }[]>((resolve) => {
        const deck =
          document.querySelector<HTMLIFrameElement>(
            'iframe#deck',
          )?.contentWindow
        if (!deck) throw new Error('Missing deck frame')
        const replies: { id: number; signature: string }[] = []
        const ask = (id: number) =>
          deck.postMessage({ type: 'slide:sign-request', id }, origin)
        const receive = (event: MessageEvent) => {
          if (
            event.source !== deck ||
            event.origin !== origin ||
            event.data?.type !== 'slide:sign'
          )
            return
          replies.push(event.data)
          if (event.data.id === 1) {
            deck.postMessage({ type: 'slide:turn', turn: 'next' }, origin)
            ask(2147483647)
          } else if (event.data.id === 2147483647) {
            removeEventListener('message', receive)
            resolve(replies)
          }
        }
        addEventListener('message', receive)
        ask(0.5)
        ask(0)
        ask(1)
      }),
    new URL(frame.url()).origin,
  )
}

const secondPageText = {
  type: 'slide:text',
  id: 'ask-1',
  page: 2,
  texts: ['二ページ目', '本文と ', '強調', ' と 2026'],
}

const english = ['Page two', 'Body and', 'bold', 'and 2026']
const translation = (texts: string[], id = 'ask-1') => ({
  type: 'slide:translation',
  id,
  texts,
})
const textRequest = (id = 'ask-1') => ({ type: 'slide:text-request', id })

async function translationFixture(page: Page) {
  expect(await askForText(page, ['ask-1'])).toEqual([secondPageText])
  const frame = await deckFrame(page)
  const origin = new URL(frame.url()).origin
  // The final text request marks when the frame has handled the whole batch.
  const send = (...messages: Record<string, unknown>[]) =>
    page.evaluate(
      ({ origin, messages }) =>
        new Promise<unknown[]>((resolve) => {
          const deck =
            document.querySelector<HTMLIFrameElement>(
              'iframe#deck',
            )?.contentWindow
          if (!deck) throw new Error('Missing deck frame')
          const replies: unknown[] = []
          const receive = (event: MessageEvent) => {
            if (event.source !== deck || event.origin !== origin) return
            if (event.data?.type === 'slide:translated')
              replies.push(event.data)
            if (event.data?.type !== 'slide:text') return
            replies.push(event.data)
            removeEventListener('message', receive)
            resolve(replies)
          }
          addEventListener('message', receive)
          for (const message of messages) deck.postMessage(message, origin)
        }),
      { origin, messages },
    )
  return { send, frame, second: frame.locator('section[id="2"]') }
}

const translated = { type: 'slide:translated', id: 'ask-1' }

const labelMessage = (text: unknown) => ({
  type: 'slide:translation-label',
  text,
})
const labelSelector = '[data-slide-translation-label]'
const labelCaption = '英語から自動翻訳'

async function labeledPage(page: Page) {
  const { send, frame } = await translationFixture(page)
  await send(translation(english), labelMessage(labelCaption), textRequest())
  const label = frame.locator(labelSelector)
  expect(await label.count()).toBe(1)
  expect(await label.textContent()).toBe(labelCaption)
  return { send, label }
}

test('F50-AC40: Given a translated page, When the viewer sends a label, Then a fixed status appears without intercepting pointer events', async () => {
  await withPage(async (page) => {
    const { label } = await labeledPage(page)
    expect(
      await label.evaluate((el) => [
        el.parentElement === document.documentElement,
        el.localName,
        el.getAttribute('translate'),
        el.getAttribute('role'),
        getComputedStyle(el).position,
        getComputedStyle(el).pointerEvents,
        // The stage and the inverse ink of the design tokens.
        getComputedStyle(el).backgroundColor,
        getComputedStyle(el).color,
      ]),
    ).toEqual([
      true,
      'div',
      'no',
      'status',
      'fixed',
      'none',
      'rgb(0, 0, 0)',
      'rgb(255, 255, 255)',
    ])
  })
}, 30000)

test('F50-AC40: Given a visible label, When the viewer sends null, Then the label is removed', async () => {
  await withPage(async (page) => {
    const { send, label } = await labeledPage(page)
    await send(labelMessage(null), textRequest())
    expect(await label.count()).toBe(0)
  })
}, 30000)

test('F50-AC40: Given a visible label, When its text changes, Then the same element shows the new text', async () => {
  await withPage(async (page) => {
    const { send, label } = await labeledPage(page)
    const original = await label.elementHandle()
    await send(labelMessage('Automatic translation'), textRequest())
    expect(await label.count()).toBe(1)
    expect(await label.evaluate((el, before) => el === before, original)).toBe(
      true,
    )
    expect(await label.textContent()).toBe('Automatic translation')
  })
}, 30000)

test('F50-AC40: Given a visible label, When the viewer sends an invalid value, Then the label is removed', async () => {
  await withPage(async (page) => {
    const { send, label } = await labeledPage(page)
    for (const invalid of ['', 'x'.repeat(66), 7]) {
      await send(labelMessage(labelCaption), textRequest())
      expect(await label.count()).toBe(1)
      await send(labelMessage(invalid), textRequest())
      expect(await label.count()).toBe(0)
    }
  })
}, 30000)

test('F50-AC40: Given a visible label, When the viewer requests the page text, Then only the original sentences are returned', async () => {
  await withPage(async (page) => {
    const { send } = await labeledPage(page)
    expect(await send(textRequest())).toEqual([secondPageText])
  })
}, 30000)

test('F50-AC40: Given label text containing markup, When the viewer sends it, Then the label shows literal text without child elements', async () => {
  await withPage(async (page) => {
    const { send, label } = await labeledPage(page)
    const markup = '<img src=x onerror=alert(1)>'
    await send(labelMessage(markup), textRequest())
    expect(await label.textContent()).toBe(markup)
    expect(await label.locator(':scope > *').count()).toBe(0)
  })
}, 30000)

test('F50-AC40: Given a label message that does not come from the viewer, When it arrives, Then no label appears', async () => {
  await withPage(async (page) => {
    const { frame } = await translationFixture(page)
    await frame.evaluate((data) => {
      window.dispatchEvent(
        new MessageEvent('message', {
          data,
          source: window,
          origin: location.origin,
        }),
      )
    }, labelMessage(labelCaption))
    expect(await frame.locator(labelSelector).count()).toBe(0)
  })
}, 30000)

test('F50-AC7: Given the sentences of a page were asked for, When the viewer hands over their translation, Then the page shows it, white space at the ends kept, and the slides say so with the same id', async () => {
  await withPage(async (page) => {
    const { send, second } = await translationFixture(page)
    expect(await send(translation(english), textRequest())).toEqual([
      translated,
      secondPageText,
    ])
    expect(await second.locator('h1').textContent()).toBe('Page two')
    expect(await second.locator('p').first().textContent()).toBe(
      'Body and bold and 2026',
    )
    expect(await second.locator('code').textContent()).toBe('const 変数 = 1')
  })
}, 30000)

test('Given a translated node that the slide then rewrites in place, When the sentences are asked for and the original is asked for, Then the new text counts as the original and is not overwritten', async () => {
  await withPage(async (page) => {
    const { send, second } = await translationFixture(page)
    await send(translation(english), textRequest())
    await second.locator('h1').evaluate((heading) => {
      if (heading.firstChild instanceof Text)
        heading.firstChild.data = '書き換え'
    })
    const [again] = (await send(textRequest('again'))) as {
      texts: string[]
    }[]
    expect(again?.texts[0]).toBe('書き換え')
    await send({ type: 'slide:original' }, textRequest('last'))
    expect(await second.locator('h1').textContent()).toBe('書き換え')
  })
}, 30000)

test('Given a node the slide rewrote after its sentences were asked for, When the translation of the old text is handed over, Then the page keeps the new text and the slides say nothing', async () => {
  await withPage(async (page) => {
    const { send, second } = await translationFixture(page)
    await second.locator('h1').evaluate((heading) => {
      if (heading.firstChild instanceof Text)
        heading.firstChild.data = '書き換え'
    })
    const replies = (await send(
      translation(english),
      textRequest('after'),
    )) as {
      type: string
      texts?: string[]
    }[]
    expect(replies.map((reply) => reply.type)).toEqual(['slide:text'])
    expect(replies[0]?.texts?.[0]).toBe('書き換え')
    expect(await second.locator('h1').textContent()).toBe('書き換え')
  })
}, 30000)

test('F50-AC38: Given the original was asked for, When a translation with the old id is handed over, Then the page stays and the slides say nothing', async () => {
  await withPage(async (page) => {
    const { send, second } = await translationFixture(page)
    await send(translation(english), textRequest())
    expect(
      await send(
        { type: 'slide:original' },
        translation(english),
        textRequest('after'),
      ),
    ).toEqual([{ ...secondPageText, id: 'after' }])
    expect(await second.locator('h1').textContent()).toBe('二ページ目')
  })
}, 30000)

test('F50-AC24: Given a translation that holds tags, When it is handed over, Then the tags are shown as characters and no element is made', async () => {
  await withPage(async (page) => {
    const { send, second } = await translationFixture(page)
    const tags = '<img src=x onerror=alert(1)><b>太字</b>'
    await send(translation([tags, ...english.slice(1)]), textRequest())
    const heading = second.locator('h1')
    expect(await heading.textContent()).toBe(tags)
    expect(await heading.evaluate((el) => el.children.length)).toBe(0)
  })
}, 30000)

test('Given a translation with another id, or with another number of texts, When it is handed over, Then the page stays as it is and the slides say nothing', async () => {
  await withPage(async (page) => {
    const { send, second } = await translationFixture(page)
    const before = await second.textContent()
    for (const invalid of [translation(english, 'other'), translation([])]) {
      expect(await send(invalid, textRequest())).toEqual([secondPageText])
      expect(await second.textContent()).toBe(before)
    }
    expect(await send(translation(english), textRequest())).toEqual([
      translated,
      secondPageText,
    ])
  })
}, 30000)

test('F50-AC38: Given two pages were translated, When the viewer asks for the original language, Then both pages show their own text again', async () => {
  await withPage(async (page) => {
    const { send, frame, second } = await translationFixture(page)
    await send(translation(english), textRequest())
    expect(await second.locator('h1').textContent()).toBe('Page two')
    await frame.evaluate(() => {
      location.hash = '3'
    })
    const thirdPageText = {
      type: 'slide:text',
      page: 3,
      texts: ['三ページ目'],
      id: 'ask-3',
    }
    expect(await send(textRequest('ask-3'))).toEqual([thirdPageText])
    await send(translation(['Page three'], 'ask-3'), textRequest('ask-3'))
    const third = frame.locator('section[id="3"] h1')
    expect(await third.textContent()).toBe('Page three')
    await send({ type: 'slide:original' }, textRequest())
    expect(await second.locator('h1').textContent()).toBe('二ページ目')
    expect(await third.textContent()).toBe('三ページ目')
  })
}, 30000)

const maskSelector = 'style[data-slide-translation-mask]'
const releaseMessage = { type: 'slide:translation-release' }

/** Translates page 2, then turns to page 3 and waits until the slides have told the viewer. */
async function translatedThenTurned(page: Page) {
  const fixture = await translationFixture(page)
  await fixture.send(translation(english), textRequest())
  await fixture.frame.evaluate(() => {
    location.hash = '3'
  })
  return { ...fixture, third: fixture.frame.locator('section[id="3"] h1') }
}

const colorOf = (heading: Locator) =>
  heading.evaluate((element) => getComputedStyle(element).color)

test('F50-AC35: Given a translated page, When the reader turns to a page that is not translated yet, Then its text is see-through until the translation shows, and the original never shows', async () => {
  await withPage(async (page) => {
    const { send, frame, third } = await translatedThenTurned(page)
    await expect.poll(() => frame.locator(maskSelector).count()).toBe(1)
    expect(await colorOf(third)).toBe('rgba(0, 0, 0, 0)')
    await send(textRequest('ask-3'))
    await send(translation(['Page three'], 'ask-3'), textRequest('ask-3'))
    expect(await third.textContent()).toBe('Page three')
    expect(await frame.locator(maskSelector).count()).toBe(0)
    expect(await colorOf(third)).not.toBe('rgba(0, 0, 0, 0)')
  })
}, 30000)

test('F50-AC35: Given a see-through page, When the viewer says no translation will come, Then the page shows as it is', async () => {
  await withPage(async (page) => {
    const { send, frame, third } = await translatedThenTurned(page)
    await expect.poll(() => frame.locator(maskSelector).count()).toBe(1)
    await send(releaseMessage, textRequest('ask-3'))
    expect(await frame.locator(maskSelector).count()).toBe(0)
    expect(await third.textContent()).toBe('三ページ目')
    expect(await colorOf(third)).not.toBe('rgba(0, 0, 0, 0)')
  })
}, 30000)

test('F50-AC35: Given a see-through page, When the viewer asks for the original language, Then the page shows as it is and later pages are not hidden', async () => {
  await withPage(async (page) => {
    const { send, frame } = await translatedThenTurned(page)
    await expect.poll(() => frame.locator(maskSelector).count()).toBe(1)
    await send({ type: 'slide:original' }, textRequest('ask-3'))
    expect(await frame.locator(maskSelector).count()).toBe(0)
    await frame.evaluate(() => {
      location.hash = '1'
    })
    await send(textRequest('ask-1'))
    expect(await frame.locator(maskSelector).count()).toBe(0)
  })
}, 30000)

test('F50-AC35: Given slides that were never translated, When the reader turns a page, Then the text is not hidden', async () => {
  await withPage(async (page) => {
    const { send, frame } = await translationFixture(page)
    await frame.evaluate(() => {
      location.hash = '3'
    })
    await send(textRequest('ask-3'))
    expect(await frame.locator(maskSelector).count()).toBe(0)
  })
}, 30000)

test('F50-AC35: Given a see-through page that the viewer never answers for, When a few seconds pass, Then the page shows by itself', async () => {
  await withPage(async (page) => {
    const { frame, third } = await translatedThenTurned(page)
    await expect.poll(() => frame.locator(maskSelector).count()).toBe(1)
    await expect
      .poll(() => frame.locator(maskSelector).count(), { timeout: 10000 })
      .toBe(0)
    expect(await colorOf(third)).not.toBe('rgba(0, 0, 0, 0)')
  })
}, 30000)

test('Given a translated page, When its sentences are asked for again, Then the original sentences come back, not the translation', async () => {
  await withPage(async (page) => {
    const { send } = await translationFixture(page)
    expect(await send(translation(english), textRequest('again'))).toEqual([
      translated,
      { ...secondPageText, id: 'again' },
    ])
  })
}, 30000)

test('Given a translation that holds no letter, When the sentences are asked for again, Then every original sentence still comes back', async () => {
  await withPage(async (page) => {
    const { send } = await translationFixture(page)
    expect(
      await send(translation(['→', '…', '・', '2026']), textRequest('again')),
    ).toEqual([translated, { ...secondPageText, id: 'again' }])
  })
}, 30000)

test('F50-AC7 F50-AC8: Given slides on their second page, When the viewer asks for the text, Then the sentences of that page come back in order, with the id and the page, and none of another page', async () => {
  await withPage(async (page) => {
    expect(await askForText(page, ['ask-1'])).toEqual([secondPageText])
  })
}, 30000)

test('Given a page with code, a part marked not to translate, text of a figure and text without letters, When the viewer asks for the text, Then none of them is among the sentences', async () => {
  await withPage(async (page) => {
    expect(await askForText(page, ['ask-1'])).toEqual([secondPageText])
  })
}, 30000)

test('Given a request whose id is not letters, digits and hyphens, When it is posted, Then the slides answer nothing, and a valid request after it is answered', async () => {
  await withPage(async (page) => {
    expect(await askForText(page, ['bad!', 'ask-1'])).toEqual([secondPageText])
  })
}, 30000)

test('F50-AC34: Given slides that are still loading, When the viewer asks for the text of the page, Then the answer waits for the page instead of saying it has no text', async () => {
  await withPage(async (page) => {
    // The frame reports "loading" while its flag is set, from the start, so
    // the test decides when the document is done.
    await page.addInitScript(() => {
      if (window === window.top) return
      Object.assign(window, { loading: true })
      Object.defineProperty(Document.prototype, 'readyState', {
        configurable: true,
        get: () =>
          (window as unknown as { loading?: boolean }).loading
            ? 'loading'
            : 'complete',
      })
    })
    await page.goto(`${TEST_ORIGIN}/@owner/marp/2`)
    const frame = await deckFrame(page)
    const origin = new URL(frame.url()).origin
    await page.evaluate(() => {
      const seen: Record<string, unknown>[] = []
      Object.assign(window, { seen })
      addEventListener('message', (event) => {
        if (String(event.data?.type).startsWith('slide:')) seen.push(event.data)
      })
    })
    const seen = () =>
      page.evaluate(
        () => (window as unknown as { seen: Record<string, unknown>[] }).seen,
      )
    await page.evaluate(() => {
      ;(window as unknown as { seen: unknown[] }).seen.length = 0
    })
    // The page request after the text request marks that the frame has handled both.
    await page.evaluate((origin) => {
      const deck =
        document.querySelector<HTMLIFrameElement>('iframe#deck')?.contentWindow
      deck?.postMessage({ type: 'slide:text-request', id: 'late' }, origin)
      deck?.postMessage({ type: 'slide:page-request' }, origin)
    }, origin)
    await expect
      .poll(async () => (await seen()).map((message) => message.type))
      .toContain('slide:page')
    expect((await seen()).map((message) => message.type)).not.toContain(
      'slide:text',
    )
    await frame.evaluate(() => {
      Object.assign(window, { loading: false })
      document.dispatchEvent(new Event('DOMContentLoaded'))
    })
    await expect
      .poll(async () =>
        (await seen()).find(
          (message) => message.type === 'slide:text' && message.id === 'late',
        ),
      )
      .toEqual({ ...secondPageText, id: 'late' })
  })
}, 30000)

test('F50-AC72: Given slides opened as the top document, as a page image is shot, When a text request reaches them, Then they post nothing', async () => {
  await withPage(async (page) => {
    await page.goto(`${TEST_ORIGIN}/@owner/marp/2`)
    const frame = await deckFrame(page)
    await page.goto(frame.url())
    await page
      .locator('svg[data-marpit-svg]')
      .first()
      .waitFor({ state: 'attached' })
    const count = await page.evaluate((origin) => {
      let calls = 0
      window.postMessage = () => {
        calls++
      }
      window.dispatchEvent(
        new MessageEvent('message', {
          data: { type: 'slide:text-request', id: 'ask-1' },
          origin,
          source: window,
        }),
      )
      return calls
    }, TEST_ORIGIN)
    expect(count).toBe(0)
  })
}, 30000)

test('F49-AC38: Given slides of Slidev whose first page holds a decoy "1 / 100", When the viewer tells the frame vertical reading, Then the total is the one of the controls label', async () => {
  await withPage(async (page) => {
    await page.goto(`${TEST_ORIGIN}/@owner/slidev`)
    const frame = await deckFrame(page)
    const origin = new URL(frame.url()).origin
    await frame.goto(`${origin}/index.html#1`)
    await frame.waitForURL(`${origin}/1`)
    const reports = await page.evaluate(async (origin) => {
      const deck =
        document.querySelector<HTMLIFrameElement>('iframe#deck')?.contentWindow
      if (!deck) throw new Error('Missing deck frame')
      const reportAfter = (
        message: { type: string; mode?: string },
        accepts: (data: { total?: unknown }) => boolean = () => true,
      ) =>
        new Promise<unknown>((resolve) => {
          const receive = (event: MessageEvent) => {
            if (
              event.source !== deck ||
              event.origin !== origin ||
              event.data?.type !== 'slide:page' ||
              !accepts(event.data)
            )
              return
            removeEventListener('message', receive)
            resolve(event.data)
          }
          addEventListener('message', receive)
          deck.postMessage(message, origin)
        })
      const before = await reportAfter({ type: 'slide:page-request' })
      // Queue a report without a total ahead of the vertical reading response.
      deck.postMessage({ type: 'slide:page-request' }, origin)
      const vertical = await reportAfter(
        { type: 'slide:reading', mode: 'vertical' },
        (data) => typeof data.total === 'number',
      )
      return { before, vertical }
    }, origin)
    expect(reports.before).toEqual({ type: 'slide:page', page: 1 })
    expect(reports.vertical).toMatchObject({ page: 1, total: 3 })
  })
}, 30000)

// The viewer asks every frame to load the service's offline script
// (F37, docs/dev/f37-offline-reading.md). A policy of the author's that does
// not name 'self' refuses it, which Firefox reports as a violation; keeping
// the version for offline reading is then simply off, by design. That one
// script is left out of what these checks count: the page script itself,
// which this test is about, must still violate nothing.
const OFFLINE_SCRIPT = /_preview\/offline\.js/
const apartFromOfflineScript = (lines: string[]) =>
  lines.filter((line) => !OFFLINE_SCRIPT.test(line))

test.each([
  ["default-src 'none'; script-src 'unsafe-inline'", 'unsafe'],
  ["script-src 'self'", 'self'],
  ["script-src 'sha256-…'", 'hashed'],
  ["script-src 'nonce-…' 'strict-dynamic'", 'nonce'],
  ['no policy', 'open'],
])(
  'F03-AC143, F03-AC145, F03-AC151: Given slides with %s, When the reader turns pages in the viewer, Then the address follows, the author’s script keeps working, and no policy is violated',
  async (_, slug) => {
    await withPage(async (page, logged) => {
      const { frame, deck } = await openAtThree(page, slug)
      expect(await deck.locator('#title').textContent()).toBe('発表のスライド')
      await deck.locator('#push').dispatchEvent('click')
      await page.waitForURL((url) => url.pathname === `/@owner/${slug}/2`)
      // The author's wrapper ran too: it sits around the page script's.
      expect(await deck.locator('#said').textContent()).toBe('pushed 1')
      await deck.locator('#hash').dispatchEvent('click')
      await page.waitForURL((url) => url.pathname === `/@owner/${slug}/4`)
      expect(apartFromOfflineScript(await violations(frame))).toEqual([])
      expect(
        apartFromOfflineScript(logged).filter((text) => CSP_MESSAGE.test(text)),
      ).toEqual([])
    })
  },
  30000,
)

test('F03-AC196: Given slides that only name a tool in their title and text, and keep the page in the fragment from 1, When they are opened at /3 and turned, Then page 3 is told and the address follows from 1', async () => {
  await withPage(async (page) => {
    // openAtThree waits for the viewer to be told page 3: not read from 0.
    const { deck } = await openAtThree(page, 'named')
    expect(await deck.locator('#title').textContent()).toContain('reveal.js')
    await deck.locator('#push').dispatchEvent('click')
    await page.waitForURL((url) => url.pathname === '/@owner/named/2')
    await deck.locator('#hash').dispatchEvent('click')
    await page.waitForURL((url) => url.pathname === '/@owner/named/4')
  })
}, 30000)

test.each(['suraido-css', 'suraido-scale'])(
  'F03-AC195: Given hand-written slides (%s) with only one sign of suraido.js, and the fragment from 1, When they are opened at /3 and turned, Then they are not read as suraido.js: page 3 is told, and the address follows from 1',
  async (slug) => {
    await withPage(async (page) => {
      const { deck } = await openAtThree(page, slug)
      await deck.locator('#push').dispatchEvent('click')
      await page.waitForURL((url) => url.pathname === `/@owner/${slug}/2`)
      await deck.locator('#hash').dispatchEvent('click')
      await page.waitForURL((url) => url.pathname === `/@owner/${slug}/4`)
      // Not moved on to page 2 of suraido.js's count either.
      expect(await deck.locator('#said').textContent()).toBe('pushed 1')
    })
  },
  30000,
)

test('F03-AC145: Given slides whose policy refuses an inline script of theirs, When they are opened, Then the violation is seen, as the checks above rely on', async () => {
  await withPage(async (page) => {
    await page.goto(`${TEST_ORIGIN}/@owner/refused`)
    const frame = await deckFrame(page)
    await expect.poll(() => violations(frame)).not.toEqual([])
  })
}, 30000)

test('F03-AC146: Given slides that load the page script from its file as well, When the reader turns a page, Then the viewer is told of it once', async () => {
  await withPage(async (page) => {
    const { deck } = await openAtThree(page, 'loading')
    await page.evaluate(() => {
      const told: number[] = []
      ;(window as unknown as { told: number[] }).told = told
      addEventListener('message', (event) => {
        if (event.data?.type === 'slide:page') told.push(event.data.page)
      })
    })
    await deck.locator('#push').dispatchEvent('click')
    await page.waitForURL((url) => url.pathname === '/@owner/loading/2')
    await new Promise((resolve) => setTimeout(resolve, 500))
    expect(
      await page.evaluate(() => (window as unknown as { told: number[] }).told),
    ).toEqual([2])
  })
}, 30000)

test('F03-AC174: Given slides that keep their page in the query as peitho does, When the reader turns pages in the viewer, Then the address follows the query, not the fragment the slides were opened with', async () => {
  await withPage(async (page) => {
    const { deck } = await openAtThree(page, 'query')
    await deck.locator('#push').dispatchEvent('click')
    await page.waitForURL((url) => url.pathname === '/@owner/query/5')
    await deck.locator('#hash').dispatchEvent('click')
    await page.waitForURL((url) => url.pathname === '/@owner/query')
  })
}, 30000)

test('F03-AC174: Given slides whose query holds no page number, When they turn to it, Then the viewer is told nothing, even with a page in the fragment', async () => {
  await withPage(async (page) => {
    const { deck } = await openAtThree(page, 'query')
    await page.evaluate(() => {
      const told: number[] = []
      ;(window as unknown as { told: number[] }).told = told
      addEventListener('message', (event) => {
        if (event.data?.type === 'slide:page') told.push(event.data.page)
      })
    })
    await deck.locator('#odd').dispatchEvent('click')
    await new Promise((resolve) => setTimeout(resolve, 500))
    expect(
      await page.evaluate(() => (window as unknown as { told: number[] }).told),
    ).toEqual([])
    expect(new URL(page.url()).pathname).toBe('/@owner/query/3')
  })
}, 30000)

type TextReply = { id: string; page: number; texts: string[] }

/** Opens the slides at a page, posts the requests one by one, and returns the answer to each. */
async function askAt(
  page: Page,
  slug: string,
  at: number,
  requests: { id: string; page?: unknown }[],
) {
  await page.goto(`${TEST_ORIGIN}/@owner/${slug}/${at}`)
  const frame = await deckFrame(page)
  const origin = new URL(frame.url()).origin
  return page.evaluate(
    ({ origin, at, requests }) =>
      new Promise<TextReply[]>((resolve) => {
        const deck =
          document.querySelector<HTMLIFrameElement>(
            'iframe#deck',
          )?.contentWindow
        if (!deck) throw new Error('Missing deck frame')
        const replies: TextReply[] = []
        const receive = (event: MessageEvent) => {
          if (event.source !== deck || event.origin !== origin) return
          if (event.data?.type === 'slide:page' && event.data.page === at) {
            for (const request of requests)
              deck.postMessage(
                { type: 'slide:text-request', ...request },
                origin,
              )
          }
          if (event.data?.type !== 'slide:text') return
          replies.push(event.data)
          if (replies.length === requests.length) {
            removeEventListener('message', receive)
            resolve(replies)
          }
        }
        addEventListener('message', receive)
        deck.postMessage({ type: 'slide:page-request' }, origin)
      }),
    { origin, at, requests },
  )
}

test('F50-AC60: Given slides that show one page at a time, When the viewer asks for the text of the next page, Then the sentences are those the page gives once it is on screen, with its page', async () => {
  await withPage(async (page) => {
    const [ahead] = await askAt(page, 'sections', 2, [{ id: 'ahead', page: 3 }])
    expect(ahead).toEqual({
      type: 'slide:text',
      id: 'ahead',
      page: 3,
      texts: ['三ページ目', '本文と ', '強調'],
    })
    const [shown] = await askAt(page, 'sections', 3, [{ id: 'shown' }])
    expect(shown?.texts).toEqual(ahead?.texts)
  })
}, 30000)

test.each([
  ['beyond the last page', 9],
  ['before the first page', 0],
  ['a number with a fraction', 2.5],
  ['not a number', '3'],
])(
  'F50-AC60: Given a request for the text of a page %s, When it is posted, Then no other page answers in its place',
  async (_, asked) => {
    await withPage(async (page) => {
      const [reply] = await askAt(page, 'sections', 2, [
        { id: 'odd', page: asked },
      ])
      const own = asked === 2.5 || asked === '3'
      expect(reply?.page).toBe(own ? 2 : asked)
      expect(reply?.texts).toEqual(own ? ['二ページ目'] : [])
    })
  },
  30000,
)

test('F50-AC60: Given the viewer asked for the text of the page on screen and then of the next page, When the translation of the first request is handed over, Then it is written to the page on screen', async () => {
  await withPage(async (page) => {
    const { send, second } = await translationFixture(page)
    await send(
      { type: 'slide:text-request', id: 'ahead', page: 3 },
      translation(english),
    )
    await expect.poll(() => second.locator('h1').textContent()).toBe('Page two')
  })
}, 30000)
