import { Hono } from 'hono'
import { expect, test, vi } from 'vitest'
import { afterAnswer, type Later } from './after-answer'

test('Given a request with the context of a Worker, When the parts of its page ask what comes after it, Then they get the same, which the Worker holds on for, and another request gets another', async () => {
  const got: Later[] = []
  const work = vi.fn(async () => {})
  const app = new Hono().get('/', (c) => {
    got.push(afterAnswer(c), afterAnswer(c))
    afterAnswer(c)(work)
    return c.text('page')
  })
  const waitUntil = vi.fn()
  const context = { waitUntil, passThroughOnException() {}, props: {} }
  for (let n = 0; n < 2; n++) await app.request('/', {}, {}, context)
  expect(got[0]).toBe(got[1])
  expect(got[2]).not.toBe(got[0])
  expect(waitUntil).toHaveBeenCalledTimes(2)
  expect(work).toHaveBeenCalledTimes(2)
})

test('Given a request without one, When something is left for later, Then it is not done, and the page is answered', async () => {
  const work = vi.fn(async () => {})
  const app = new Hono().get('/', (c) => {
    afterAnswer(c)(work)
    return c.text('page')
  })
  expect((await app.request('/')).status).toBe(200)
  expect(work).not.toHaveBeenCalled()
})
