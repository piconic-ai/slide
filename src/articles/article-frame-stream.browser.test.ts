import type { Page } from 'playwright'
import { expect, test } from 'vitest'
import { english, original } from '../share/test-reading-translation'
import { articleReader, label, target, title } from './test-article-stream'

const read = await articleReader(true)
const legacyReader = await articleReader(false)
const batch = [1, 2, 3].map((page) => ({
  page,
  texts: [title, '第' + page + '章'],
}))
const box = (page: Page, n: number) =>
  page.locator(`div[data-article-frame-page="${n}"]`)
const heading = (page: Page, n: number) =>
  box(page, n).frameLocator('iframe').locator('svg.current h1:visible')

async function remember(page: Page, n: number) {
  const text = heading(page, n)
  await expect.poll(() => text.allTextContents()).toEqual([original(title, n)])
  const frame = box(page, n).locator('iframe')
  const node = await frame.elementHandle()
  const bounds = await frame.boundingBox()
  expect(bounds?.width).toBeGreaterThan(0)
  expect(bounds?.height).toBeGreaterThan(0)
  return async (expected: string) => {
    await expect.poll(() => text.allTextContents()).toEqual([expected])
    expect(await frame.evaluate((el, old) => el === old, node)).toBe(true)
    expect(await frame.boundingBox()).toEqual(bounds)
  }
}

// Count after both replies and a chance to send queued work.
async function roundTrip(page: Page) {
  for (const n of [2, 3]) {
    const iframe = box(page, n).locator('iframe')
    await iframe.evaluate((frame, number) => {
      if (!(frame instanceof HTMLIFrameElement)) throw new Error('No frame')
      const child = frame.contentWindow!
      const origin = new URL(frame.src).origin
      return new Promise<void>((resolve) => {
        function reply(event: MessageEvent) {
          if (event.source !== child || event.origin !== origin) return
          if (event.data?.type !== 'slide:page' || event.data.page !== number)
            return
          removeEventListener('message', reply)
          requestAnimationFrame(() => resolve())
        }
        addEventListener('message', reply)
        child.postMessage({ type: 'slide:page-request' }, origin)
      })
    }, n)
  }
}

async function checkSharedPost(holdMain: boolean) {
  await read(async (visit) => {
    const { page, streams, legacy, deliver, translateLink, waitForIdle } = visit
    translateLink()
    await page.locator('.article-text').getByText('Next deck').waitFor()
    await box(page, 2).evaluate((el) => el.scrollIntoView({ block: 'center' }))
    if (holdMain) {
      await page.waitForFunction(
        () =>
          !!window.releaseMainText &&
          window.articleReplies.has(2) &&
          window.articleReplies.has(3),
      )
      await roundTrip(page)
      await waitForIdle()
      expect(legacy).toEqual([[label]])
      expect(streams).toEqual([])
      await page.evaluate(() => window.releaseMainText!())
    }
    const two = await remember(page, 2)
    const three = await remember(page, 3)
    await expect.poll(() => streams).toEqual([batch])
    expect(legacy).toEqual([[label]])
    deliver(3)
    await three(english(3))
    await two(original(title, 2))
    deliver(2)
    await two(english(2))
    await three(english(3))
    deliver(1)
    const main = page.frameLocator('#deck').locator('svg.current h1:visible')
    await expect.poll(() => main.allTextContents()).toEqual([english(1)])
    await roundTrip(page)
    await waitForIdle()
    expect(streams).toEqual([batch])
    expect(legacy).toEqual([[label]])
  }, holdMain)
}

test(
  'F50-AC206: Given two article frames, When page three arrives before page two, Then each frame changes in place without an extra POST',
  () => checkSharedPost(false),
  30_000,
)

test(
  'F50-AC206: Given article frames ready before the main text, When paint runs and the main reply follows, Then only the shared POST sends their sentences',
  () => checkSharedPost(true),
  30_000,
)

test('F50-AC216: Given an emphasized article link, When its translated label is clicked, Then the emphasis remains and the original destination opens', async () => {
  await read(async ({ page, streams, translateLink, deliver }) => {
    const link = page.locator('.article-text a:has(strong)')
    await link.scrollIntoViewIfNeeded()
    const strong = link.locator('strong')
    expect(await strong.textContent()).toBe(label)
    expect(await link.getAttribute('href')).toBe(target)
    await expect.poll(() => streams.length).toBe(1)
    for (const n of [3, 2, 1]) deliver(n)
    translateLink()
    await expect.poll(() => strong.textContent()).toBe('Next deck')
    expect(await link.textContent()).toBe('Next deck')
    expect(await link.getAttribute('href')).toBe(target)
    await link.click()
    await page.waitForURL(target)
  })
}, 30_000)

test('F50-AC206 (一部): Given the stream flag is off, When the article frames translate, Then only the legacy endpoint serves them', async () => {
  await legacyReader(async ({ page, streams, legacy, translateLink }) => {
    translateLink()
    await box(page, 2).scrollIntoViewIfNeeded()
    for (const n of [2, 3]) {
      const text = heading(page, n)
      await expect.poll(() => text.allTextContents()).toEqual([english(n)])
      expect(legacy).toContainEqual([original(title, n)])
    }
    await roundTrip(page)
    expect(streams).toEqual([])
  })
}, 30_000)
