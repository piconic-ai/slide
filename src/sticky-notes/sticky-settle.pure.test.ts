import { expect, test, vi } from 'vitest'
import { answerSettled, requestSettled } from './sticky-settle'

test('F48-AC74: Given no active listener, when asked then the viewer settles', async () => {
  const viewer = new EventTarget()
  await requestSettled(viewer)
})

test('F48-AC74: Given an unsubscribed responder, when asked then it is skipped', async () => {
  const viewer = new EventTarget()
  const listener = vi.fn(async () => {})
  const stop = answerSettled(viewer, listener)
  stop()
  await requestSettled(viewer)
  expect(listener).not.toHaveBeenCalled()
})

test('F48-AC74: Given two saves, when one finishes then the request still waits for the other', async () => {
  const viewer = new EventTarget()
  const first = Promise.withResolvers<void>()
  const second = Promise.withResolvers<void>()
  answerSettled(viewer, () => first.promise)
  answerSettled(viewer, () => second.promise)
  const done = vi.fn()
  const waiting = requestSettled(viewer).then(done)
  first.resolve()
  await new Promise<void>((resolve) => setImmediate(resolve))
  expect(done).not.toHaveBeenCalled()
  second.resolve()
  await waiting
  expect(done).toHaveBeenCalledOnce()
})

test('F48-AC74: Given a failed save, when the responder rejects then the request resolves', async () => {
  const viewer = new EventTarget()
  answerSettled(viewer, () => Promise.reject(new Error('save failed')))
  await expect(requestSettled(viewer)).resolves.toBeUndefined()
})
