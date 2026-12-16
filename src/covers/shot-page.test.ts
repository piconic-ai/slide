import { expect, test, vi } from 'vitest'
import { within } from './serve-routes'
import { SHOT_DEADLINE_MS } from './shot'
import { bringShotToFront } from './shot-page'

test('F50-AC218: Given a background shot page, When it is brought to front, Then the call is made once', async () => {
  const bringToFront = vi.fn(async () => {})
  await bringShotToFront({ bringToFront })
  expect(bringToFront).toHaveBeenCalledOnce()
})

test('F50-AC218: Given bringToFront rejects, When the page is brought to front, Then the shot goes on', async () => {
  const bringToFront = async () => {
    throw new Error('rejected')
  }
  await expect(bringShotToFront({ bringToFront })).resolves.toBeUndefined()
})

test('F50-AC218: Given bringToFront throws synchronously, When the page is brought to front, Then the shot goes on', async () => {
  const bringToFront = () => {
    throw new Error('unsupported')
  }
  await expect(bringShotToFront({ bringToFront })).resolves.toBeUndefined()
})

test('F50-AC218: Given the page has no bringToFront, When the page is brought to front, Then the shot goes on', async () => {
  // @ts-expect-error Older browser stand-ins lack this method at runtime.
  await expect(bringShotToFront({})).resolves.toBeUndefined()
})

test('F50-AC218: Given bringToFront never settles, When the shot deadline elapses, Then the wait times out', async () => {
  vi.useFakeTimers()
  try {
    const bringToFront = () => new Promise<never>(() => {})
    const work = within(bringShotToFront({ bringToFront }), SHOT_DEADLINE_MS)
    const expired = expect(work).rejects.toThrow('shot timed out')
    await vi.advanceTimersByTimeAsync(SHOT_DEADLINE_MS)
    await expired
  } finally {
    vi.useRealTimers()
  }
})
