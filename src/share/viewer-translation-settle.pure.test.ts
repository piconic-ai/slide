import { expect, test } from 'vitest'
import { createTranslationGate } from './viewer-translation-settle'

// A clock the test moves by hand: `sleep` finishes when the clock has moved.
function clock() {
  let time = 0
  let sleeping: { until: number; resolve: () => void }[] = []
  return {
    now: () => time,
    sleep: (ms: number) =>
      new Promise<void>((resolve) =>
        sleeping.push({ until: time + ms, resolve }),
      ),
    async advance(ms: number) {
      time += ms
      const due = sleeping.filter((entry) => entry.until <= time)
      sleeping = sleeping.filter((entry) => entry.until > time)
      for (const entry of due) entry.resolve()
      await Promise.resolve()
    },
  }
}
async function flush() {
  for (let i = 0; i < 5; i++) await Promise.resolve()
}

test('F50-AC45: Given no translation is awaited, When the end card asks, Then it may show at once', async () => {
  const time = clock()
  const gate = createTranslationGate(false, 3000, time.now, time.sleep)
  await expect(gate.settled()).resolves.toBeUndefined()
})

test('F50-AC45: Given a translation is awaited, When it arrives, Then the card waits the quiet time after it', async () => {
  const time = clock()
  const gate = createTranslationGate(true, 3000, time.now, time.sleep)
  let settled = false
  void gate.settled().then(() => (settled = true))
  await time.advance(10_000)
  await flush()
  expect(settled).toBe(false)
  gate.set(false)
  await flush()
  expect(settled).toBe(false)
  await time.advance(2999)
  await flush()
  expect(settled).toBe(false)
  await time.advance(1)
  await flush()
  expect(settled).toBe(true)
})

test('F50-AC45: Given the translation finished 1 second ago, When the card asks, Then it waits only the rest of the quiet time', async () => {
  const time = clock()
  const gate = createTranslationGate(true, 3000, time.now, time.sleep)
  gate.set(false)
  await time.advance(1000)
  let settled = false
  void gate.settled().then(() => (settled = true))
  await flush()
  expect(settled).toBe(false)
  await time.advance(1999)
  await flush()
  expect(settled).toBe(false)
  await time.advance(1)
  await flush()
  expect(settled).toBe(true)
})

test('F50-AC45: Given the card waits out the quiet time, When a page turn awaits a translation again, Then it keeps waiting', async () => {
  const time = clock()
  const gate = createTranslationGate(false, 3000, time.now, time.sleep)
  gate.set(true)
  gate.set(false)
  let settled = false
  void gate.settled().then(() => (settled = true))
  await time.advance(1500)
  gate.set(true)
  await time.advance(5000)
  await flush()
  expect(settled).toBe(false)
  gate.set(false)
  await time.advance(3000)
  await flush()
  expect(settled).toBe(true)
})

test('F50-AC45: Given the translation never settles, When the viewer is disposed, Then the waiter is not told that the page is settled', async () => {
  const time = clock()
  const gate = createTranslationGate(true, 3000, time.now, time.sleep)
  let settled = false
  void gate.settled().then(() => (settled = true))
  gate.dispose()
  await flush()
  expect(settled).toBe(false)
})
