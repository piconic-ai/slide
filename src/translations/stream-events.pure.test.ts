import { expect, it } from 'vitest'
import {
  EMPTY_EVENTS,
  encodeEvent,
  nextEvents,
  parseStreamEvent,
  type RawEvent,
  type StreamEvent,
} from './stream-events'

const translated = {
  event: 'page',
  page: 3,
  status: 'translated',
  source: 'ja',
  texts: ['"Hello"\n\ndata: {}\nevent: done\r\n<script>🙂</script>', 'Next'],
} as const

const examples: StreamEvent[] = [
  translated,
  { ...translated, source: 'en', page: Number.MAX_SAFE_INTEGER },
  { event: 'page', page: 1, status: 'skipped' },
  { event: 'page', page: 2, status: 'skipped', source: 'other' },
  { event: 'page', page: 3, status: 'skipped', source: 'ja' },
  { event: 'page', page: 4, status: 'skipped', source: 'en' },
  { event: 'page', page: 5, status: 'failed' },
  { event: 'done' },
  { event: 'error' },
]

it.each(examples)(
  'F50-AC197: Given %j, When encoded and read, Then one event survives unchanged',
  (event) => {
    const encoded = encodeEvent(event)
    const { event: name, ...data } = event
    expect(encoded).toBe(`event: ${name}\ndata: ${JSON.stringify(data)}\n\n`)
    const { state, events } = nextEvents(EMPTY_EVENTS, encoded)
    expect(events.map(parseStreamEvent)).toStrictEqual([event])
    expect(state).toStrictEqual({ kind: 'collecting', carry: '' })
  },
)

function read(parts: string[]) {
  let state = EMPTY_EVENTS
  const events: RawEvent[] = []
  for (const part of parts) {
    const result = nextEvents(state, part)
    state = result.state
    events.push(...result.events)
  }
  return events.map(parseStreamEvent)
}

const done = 'event: done\ndata: {}\n\n'

it.each(['\n', '\r\n'])(
  'F50-AC197: Given two events with %j endings, When split anywhere, Then both arrive in order',
  (ending) => {
    const input = (encodeEvent(translated) + done).replaceAll('\n', ending)
    const expected = [translated, { event: 'done' }]
    expect(read(input.split(''))).toStrictEqual(expected)
    for (let i = 0; i <= input.length; i++) {
      expect(read([input.slice(0, i), input.slice(i)])).toStrictEqual(expected)
    }
  },
)

it('F50-AC197: Given no final blank line, When reading, Then the event waits for it', () => {
  const pending = nextEvents(EMPTY_EVENTS, done.slice(0, -1))
  expect(pending.events).toEqual([])
  expect(nextEvents(pending.state, '\n').events).toEqual([
    { name: 'done', data: '{}' },
  ])
})

it('F50-AC197: Given comments and unknown fields, When reading, Then only data lines are joined and the name defaults to message', () => {
  const input =
    ': ping\n\nid: 2\ndata: first\n: note\nretry: 1\ndata:  second\n\n'
  expect(nextEvents(EMPTY_EVENTS, input).events).toEqual([
    { name: 'message', data: 'first\n second' },
  ])
})

it.each([
  ['message', '{}'],
  ['unknown', '{}'],
  ['done', 'not JSON'],
  ['error', 'null'],
  ['page', '['],
  ['page', '[]'],
])(
  'F50-AC197: Given %s with %j, When parsing, Then the event is rejected',
  (name, data) => {
    expect(parseStreamEvent({ name, data })).toBeNull()
  },
)

it.each([
  { page: 0 },
  { page: -1 },
  { page: 1.5 },
  { page: '1' },
  { page: Number.MAX_SAFE_INTEGER + 1 },
  { status: 'unknown' },
  { texts: [] },
  { texts: 'text' },
  { texts: ['ok', 1] },
  { texts: [''] },
  { texts: ['  '] },
  { source: 'other' },
  { source: undefined },
  { status: 'skipped', source: 'fr' },
  { status: 'skipped', source: null },
])(
  'F50-AC197: Given a page with %j, When parsing, Then the event is rejected',
  (invalid) => {
    const data = JSON.stringify({ ...translated, ...invalid })
    expect(parseStreamEvent({ name: 'page', data })).toBeNull()
  },
)

it.each(examples)(
  'F50-AC197: Given extra fields on %j, When encoding or parsing, Then they are dropped',
  (event) => {
    const extra = { ...event, reason: 'private' }
    expect(encodeEvent(extra)).toBe(encodeEvent(event))
    const data = JSON.stringify({ ...extra, event: 'unknown' })
    expect(parseStreamEvent({ name: event.event, data })).toStrictEqual(event)
  },
)

it.each(['\n\n', '\r\n\r\n'])(
  'F50-AC197: Given a %j separator, When a block exceeds the limit by one, Then only that block is lost',
  (separator) => {
    const block = done.slice(0, -2).padEnd(65_536)
    expect(nextEvents(EMPTY_EVENTS, block + ' ').state).toStrictEqual({
      kind: 'skipping',
      carry: '',
    })
    const input = block + separator + block + ' ' + separator + done
    expect(read([input])).toEqual([{ event: 'done' }, { event: 'done' }])
    expect(read([block, ...separator.split('')])).toEqual([{ event: 'done' }])
    expect(read([block + ' ', separator, done])).toEqual([{ event: 'done' }])
  },
)

it('F50-AC197: Given an oversized unfinished event, When its tail looks valid, Then reading resumes only after the blank line', () => {
  const large = ':'.repeat(70_000)
  const pending = nextEvents(EMPTY_EVENTS, large)
  expect(pending.state).toStrictEqual({ kind: 'skipping', carry: '' })
  expect(read([large, '\nevent: error\ndata: {}\r\n\r', '\n' + done])).toEqual([
    { event: 'done' },
  ])
})

it('F50-AC197: Given an oversized event, When the CRLF separator is split, Then skipping retains only the partial separator', () => {
  const pending = nextEvents(EMPTY_EVENTS, ':'.repeat(65_537) + '\r\n\r')
  expect(pending.state).toStrictEqual({ kind: 'skipping', carry: '\r\n\r' })
  expect(nextEvents(pending.state, '\n')).toStrictEqual({
    state: EMPTY_EVENTS,
    events: [],
  })
})
