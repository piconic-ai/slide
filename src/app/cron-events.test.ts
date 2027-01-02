import { afterAll, beforeAll, expect, test, vi } from 'vitest'
import { getPlatformProxy } from '../test-platform'
import server from './routes'
import { applyMigrations } from '../db/test-migrations'
import { testEnv } from '../publication/test-support'

const platform = await getPlatformProxy<Env>({ persist: false })
const env = testEnv(platform.env)
beforeAll(() => applyMigrations(platform.env.DB))
afterAll(() => platform.dispose())

/** Fires the Cron Trigger and returns the events logged, in order, and how many pieces of work it held the Worker for. */
async function fire(
  withEnv: Env,
  scheduledTime = Date.UTC(2026, 10, 26, 3, 17),
) {
  const events: { level: 'log' | 'error'; line: Record<string, unknown> }[] = []
  const record = (level: 'log' | 'error') => (text: unknown) =>
    events.push({ level, line: JSON.parse(String(text)) })
  vi.spyOn(console, 'log').mockImplementation(record('log'))
  vi.spyOn(console, 'error').mockImplementation(record('error'))
  const waited: Promise<unknown>[] = []
  try {
    await server.scheduled(
      { scheduledTime, cron: '17 * * * *', noRetry() {} },
      withEnv,
      {
        waitUntil: (promise: Promise<unknown>) => waited.push(promise),
        passThroughOnException() {},
        props: {},
      } as unknown as ExecutionContext,
    )
    await Promise.allSettled(waited)
  } finally {
    vi.restoreAllMocks()
  }
  return { events, waited: waited.length }
}

const eventsOf = (logged: Awaited<ReturnType<typeof fire>>['events']) =>
  logged.map(({ line }) => line.event)

/**
 * The events a task has always written, without the line every task now adds.
 * The backup's own summary is left out: cloudflare.config.ts binds its bucket, and it
 * writes that line only when a sweep runs, which depends on the clock and on the
 * bucket's state, so that the same fire gives it or not. That it runs is the
 * `cron_task` line of F39-AC17; its failure is the `backup_error` line below.
 */
const oldEventsOf = (logged: Awaited<ReturnType<typeof fire>>['events']) =>
  eventsOf(logged).filter(
    (event) =>
      event !== 'cron_task' && event !== 'alert_error' && event !== 'backup',
  )

test('Given the hourly Cron Trigger, When it fires, Then every task is started and each logs the event it always has', async () => {
  const { events, waited } = await fire(env)
  expect(waited).toBe(8)
  // The preview sweep, that of translated pictures and the backup log nothing when
  // they work; the others log a summary.
  expect(oldEventsOf(events).sort()).toEqual([
    'deck_purge',
    'feeds_read',
    'notification_sweep',
    'signup_sweep',
    'upload_cleanup',
  ])
  expect(events.every(({ level }) => level === 'log')).toBe(true)
})

test('F39-AC17: Given the hourly Cron Trigger, When it fires, Then every task, the quiet preview sweep too, leaves one cron_task line that says it worked', async () => {
  const { events } = await fire(env)
  const shaped = events
    .map(({ line }) => line)
    .filter((line) => line.event === 'cron_task')
  expect(shaped.map((line) => line.task).sort()).toEqual([
    'backup',
    'deck_purge',
    'feeds_read',
    'notification_sweep',
    'preview_sweep',
    'signup_sweep',
    'translated_shot_sweep',
    'upload_cleanup',
  ])
  expect(shaped.every((line) => line.outcome === 'ok')).toBe(true)
})

test.each([
  [19, 'd1_size'],
  [20, 'metrics_copy'],
  [21, 'translated_words_sweep'],
  [22, 'alert_collect'],
  [23, 'alert_digest'],
])(
  'F39-AC3 and F39-AC18: Given the firing at %s UTC, When it fires, Then the daily task %s runs besides the eight hourly tasks, and no other firing runs it',
  async (hour, name) => {
    const at = await fire(env, Date.UTC(2026, 10, 26, hour, 17))
    expect(at.waited).toBe(9)
    expect(
      at.events.some(
        ({ line }) => line.event === 'cron_task' && line.task === name,
      ),
    ).toBe(true)
    const other = await fire(env, Date.UTC(2026, 10, 26, (hour + 5) % 24, 17))
    expect(other.events.some(({ line }) => line.task === name)).toBe(false)
  },
)

test('Given the Trigger fires at any hour of the day, When it fires, Then the same tasks run', async () => {
  for (const hour of [0, 5, 12, 23]) {
    const { events, waited } = await fire(env, Date.UTC(2026, 10, 26, hour, 17))
    // The daily tasks run from 19 to 23 only.
    expect(waited).toBe(hour === 23 ? 9 : 8)
    expect(
      oldEventsOf(events)
        .filter(
          (event) =>
            ![
              'alert_digest',
              'd1_size',
              'alert_collect',
              'metrics_copy',
              'translated_words_sweep',
            ].includes(String(event)),
        )
        .sort(),
    ).toEqual([
      'deck_purge',
      'feeds_read',
      'notification_sweep',
      'signup_sweep',
      'upload_cleanup',
    ])
  }
})

test('Given every store fails, When the Trigger fires, Then each task that needs one logs its own error event with the fields it always had and none stops another', async () => {
  const { events, waited } = await fire({
    ...env,
    DB: undefined,
    UPLOADS: undefined,
  } as unknown as Env)
  expect(waited).toBe(8)
  const byEvent: Record<string, (typeof events)[number]> = {}
  for (const logged of events)
    if (
      logged.line.event !== 'cron_task' &&
      logged.line.event !== 'alert_error'
    )
      byEvent[String(logged.line.event)] = logged
  // Each failure is also a line of the shared shape, and an alert that, with
  // no D1, cannot be queued: that is logged by its kind and never stops a task.
  const failed = events.filter(({ line }) => line.outcome === 'failed')
  expect(failed.map(({ line }) => line.task).sort()).toEqual([
    'backup',
    'deck_purge',
    'notification_sweep',
    'preview_sweep',
    'signup_sweep',
    'translated_shot_sweep',
    'upload_cleanup',
  ])
  expect(
    events
      .filter(({ line }) => line.event === 'alert_error')
      .map(({ line }) => line.kind),
  ).toEqual([
    'cron_failed',
    'cron_failed',
    'cron_failed',
    'cron_failed',
    'cron_failed',
    'cron_failed',
    'cron_failed',
  ])
  expect(Object.keys(byEvent).sort()).toEqual([
    'backup_error',
    'deck_purge_error',
    'feeds_read',
    'notification_sweep_error',
    'preview_sweep_error',
    'signup_sweep_error',
    'translated_shot_sweep_error',
    'upload_cleanup_error',
  ])
  // The feeds are read from a source outside D1, so they still report.
  expect(byEvent.feeds_read!.level).toBe('log')
  for (const [event, { level }] of Object.entries(byEvent))
    if (event !== 'feeds_read') expect(level).toBe('error')
  // These two carry the start of the message as well as the name.
  for (const event of ['upload_cleanup_error', 'deck_purge_error'])
    expect(Object.keys(byEvent[event]!.line).sort()).toEqual([
      'event',
      'message',
      'name',
    ])
  for (const event of [
    'backup_error',
    'notification_sweep_error',
    'preview_sweep_error',
    'signup_sweep_error',
    'translated_shot_sweep_error',
  ])
    expect(Object.keys(byEvent[event]!.line).sort()).toEqual(['event', 'name'])
})

test('Given maintenance is on, When the Trigger fires, Then it logs that it skipped and starts nothing', async () => {
  const { events, waited } = await fire({
    ...env,
    MAINTENANCE: 'on',
  } as unknown as Env)
  expect(waited).toBe(0)
  expect(eventsOf(events)).toEqual(['scheduled_skipped_maintenance'])
})

test("F39-AC18: Given the 19 o'clock firing, When it fires, Then the size of D1 is logged once, in bytes, under the event d1_size", async () => {
  const { events } = await fire(env, Date.UTC(2026, 10, 26, 19, 17))
  const sizes = events.filter(({ line }) => line.event === 'd1_size')
  expect(sizes).toHaveLength(1)
  expect(Object.keys(sizes[0]!.line).sort()).toEqual(['bytes', 'event'])
  expect(Number(sizes[0]!.line.bytes)).toBeGreaterThan(0)
})
