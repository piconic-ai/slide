import { expect, it } from 'vitest'
import { fixedSleeps } from './fixed-sleeps.mjs'

it.each([
  ['new Promise((resolve) => { setTimeout(resolve, 100) })', 1],
  ['new Promise(function (resolve) { setTimeout(resolve, 100) })', 1],
  ['new Promise((resolve, reject) => setTimeout(resolve, 100))', 1],
  ['new Promise((resolve: () => void) => setTimeout(resolve, 100))', 1],
  ['new Promise(async (resolve) => setTimeout(resolve, 100))', 1],
  ['new Promise((resolve) => setTimeout(() => resolve(), 100))', 1],
  ['new Promise((resolve) => window.setTimeout(resolve, 100))', 1],
  ['new Promise((resolve) => globalThis.setTimeout(resolve, 100))', 1],
  [
    "import { setTimeout as delay } from 'node:timers/promises'; await delay(100); await delay(10)",
    2,
  ],
  [
    "import { setTimeout } from 'node:timers/promises'; await setTimeout(100)",
    1,
  ],
  [
    "import { setTimeout as delay } from 'timers/promises'; await delay(100)",
    1,
  ],
  ['page.waitForTimeout(600)', 1],
  ['target.page().waitForTimeout(600)', 1],
  ['await new Promise((resolve) => setTimeout(resolve, 1500))', 1],
  ['await new Promise((r) => setTimeout(r, SETTLED))', 1],
  ['await new Promise<void>((done) => setTimeout(done, 0))', 1],
  ['await new Promise((resolve) =>\n setTimeout(resolve, left + 50),\n)', 1],
  ['page.waitForTimeout(1); page.waitForTimeout(2)', 2],
  ['`await page.waitForTimeout(1)`', 1],
  ['{ setTimeout, clearTimeout }', 0],
  ['schedule: (callback, delay) => setTimeout(callback, delay)', 0],
  [
    "new Promise((resolve) => setTimeout(() => resolve('unreadable in 2s'), 2000))",
    0,
  ],
  ['new Promise((r) => setTimeout(other, 100))', 0],
  ['new Promise((r) => setTimeout(r, 100, value))', 0],
  [
    'vi.useFakeTimers(); vi.advanceTimersByTimeAsync(100); page.clock.runFor(100)',
    0,
  ],
  ['// page.waitForTimeout(1)\npage.waitForTimeout(2)', 1],
  ['/* page.waitForTimeout(1)\nnew Promise((r) => setTimeout(r, 2)) */', 0],
  ["page.route('**/*', handler); page.waitForTimeout(1) /* comment */", 1],
  ['new Promise(r => setTimeout(r, Math.max(now(), delays[i + 1])))', 1],
  ['', 0],
])(
  'Given %j, when checked, then %i fixed sleeps are found',
  (source, count) => {
    expect(fixedSleeps(source)).toBe(count)
  },
)

const sleep = 'await new Promise((resolve) => setTimeout(resolve, 100))'
const generic =
  'const json = async <T>(res: Response): Promise<T> => res.json()'
const jsx = 'const view = <div>{1}</div>'

it.each([
  ['src/a.test.ts', `${generic}\n${sleep}`, 1],
  ['src/a.test.tsx', `${jsx}\n${sleep}`, 1],
  ['src/a.test.mjs', sleep, 1],
])(
  'Given a sleep after syntax only valid in %s, when checked, then it is found',
  (path, source, count) => {
    expect(fixedSleeps(source, path)).toBe(count)
  },
)
