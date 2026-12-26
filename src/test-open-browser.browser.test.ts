import { expect, test } from 'vitest'
import { openTestBrowser } from './test-open-browser'

/** What fails without anyone to catch it, until the end of `during`. */
async function uncaught(during: () => Promise<void>) {
  const errors: unknown[] = []
  const note = (error: unknown) => errors.push(error)
  process.on('unhandledRejection', note)
  try {
    await during()
    // Node tells of a rejection once the promises at hand have settled.
    await new Promise((resolve) => setImmediate(resolve))
  } finally {
    process.off('unhandledRejection', note)
  }
  return errors
}

test.each(['page', 'context', 'browser'] as const)(
  'Given a request that a test is still answering, When its %s closes and the answer then fails, Then no error is left without an owner',
  async (closing) => {
    const browser = await openTestBrowser()
    const context = await browser.newContext()
    const page = await context.newPage()
    const asked = Promise.withResolvers<void>()
    const gone = Promise.withResolvers<void>()
    const answered = Promise.withResolvers<void>()
    // What a context answers is forgotten with the context.
    const routed = closing === 'context' ? context : page
    await routed.route('**/*', async () => {
      asked.resolve()
      await gone.promise
      answered.resolve()
      throw new Error('The platform is gone')
    })
    expect(
      await uncaught(async () => {
        const opened = page.goto('https://page.example/').catch(() => null)
        await asked.promise
        await { page, context, browser }[closing].close()
        gone.resolve()
        await answered.promise
        expect(await opened).toBeNull()
      }),
    ).toEqual([])
    await browser.close()
  },
)

test('Given an open page, When the answer to its request fails, Then the error is still told', async () => {
  const browser = await openTestBrowser()
  try {
    const page = await browser.newPage()
    const failed = Promise.withResolvers<void>()
    await page.route('**/*', async (route) => {
      await route.abort()
      failed.resolve()
      throw new Error('A mistake of the test')
    })
    const errors = await uncaught(async () => {
      await page.goto('https://page.example/').catch(() => null)
      await failed.promise
    })
    expect(errors).toEqual([
      expect.objectContaining({ message: 'A mistake of the test' }),
    ])
  } finally {
    await browser.close()
  }
})
