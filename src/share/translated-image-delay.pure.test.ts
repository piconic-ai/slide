import { expect, test } from 'vitest'
import { imageAction, retryDelay } from './translated-image'

const failed = { kind: 'original', reason: 'failed' }

test.each([
  ['0', 0],
  ['01', 1000],
  ['60', 60000],
  ['61', 61000],
  ['2147483', 2147483000],
  ['2147484', null],
  ['9'.repeat(400), null],
  [null, null],
  ['', null],
  [' ', null],
  [' 1', null],
  ['1 ', null],
  ['Sun, 06 Nov 1994 08:49:37 GMT', null],
  ['-1', null],
  ['+1', null],
  ['1.5', null],
  ['1e3', null],
  ['1, 2', null],
  ['１', null],
  ['abc', null],
] as const)(
  'F50-AC256: Given Retry-After %j, When a 503 arrives, Then only representable whole seconds schedule a retry',
  (header, delayMs) => {
    expect(retryDelay(header, 0)).toBe(delayMs)
    expect(imageAction(503, header)).toEqual(
      delayMs === null ? failed : { kind: 'retry', delayMs },
    )
  },
)

test.each([200, 204, 404, 429, 500])(
  'F50-AC256: Given HTTP %i, When Retry-After is present, Then the non-503 action is unchanged',
  (status) => {
    expect(imageAction(status, '1')).toEqual(imageAction(status))
    expect(imageAction(status, '1').kind).not.toBe('retry')
  },
)

test.each([0, 1, 2, 3, 4])(
  'F50-AC256: Given %i retries sent, When a 503 specifies a delay, Then a third retry is allowed but a fourth is refused',
  (attempt) => {
    expect(imageAction(503, '1', attempt)).toEqual(
      attempt < 3 ? { kind: 'retry', delayMs: 1000 } : failed,
    )
  },
)
