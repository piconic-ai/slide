import { expect, test } from 'vitest'
import { pageScript } from '../pages/script'
import { openTestBrowser } from '../test-open-browser'
import { shotFrame } from './shot-frame'
import { askFrame, readFrame } from './shot-frame-routes'

const viewer = 'https://viewer.example'
const deck = 'https://deck.example'
const caps = { maxSentences: 2, maxSentenceChars: 20, maxTotalChars: 40 }

test('F50-AC169 F50-AC179 Given a parent CSP that blocks scripts, When asking for the cover and numbered pages, Then the iframe script returns only matching sentences', async () => {
  const browser = await openTestBrowser()
  try {
    const page = await browser.newPage()
    const contentType = 'text/html; charset=utf-8'
    await page.route(deck + '/**', (route) =>
      route.fulfill({
        contentType,
        body: `<!doctype html><script>${pageScript(viewer)}</script>
          <section>表紙</section><section>本文</section>
          <script>
            if (location.hash === '#3') history.replaceState(null, '', '#2')
            const second = location.hash === '#2'
            document.querySelectorAll('section')[second ? 0 : 1].hidden = true
          </script>`,
      }),
    )
    const deploymentId = 'deck'
    async function read(number?: number) {
      const frame = shotFrame(
        viewer,
        deck,
        number === undefined
          ? { kind: 'cover', deploymentId }
          : { kind: 'page', deploymentId, page: number },
      )!
      await page.route(
        frame.url,
        (route) =>
          route.fulfill({
            contentType: 'text/html',
            headers: { 'content-security-policy': frame.csp },
            body: frame.body,
          }),
        { times: 1 },
      )
      await page.goto(frame.url)
      return readFrame(frame, caps, (question) =>
        page.evaluate(askFrame, question),
      )
    }
    expect(await read()).toEqual(['表紙'])
    expect(await read(2)).toEqual(['本文'])
    expect(await read(3)).toBeNull()
  } finally {
    await browser.close()
  }
})
