import type { Handle } from './people'

export const COMMUNITIES = [
  {
    id: 1,
    handle: 'shimokita-lt',
    name: 'しもきた LT ナイト',
    description: 'HTML でスライドを作る人の集まりです。',
    color: 'green',
    page: 'https://sample-lt-night.connpass.com/',
    admins: ['yuzu', 'nagi'],
    followers: ['yuzu', 'mio', 'rin'],
  },
  {
    id: 2,
    handle: 'yonayona-make',
    name: 'よなよな電子工作',
    description: '夜に、はんだごてを持ちよる会です。',
    color: 'navy',
    page: 'https://sample-yonayona.connpass.com/',
    admins: ['sora'],
    followers: ['yuzu'],
  },
] as const satisfies readonly Readonly<{
  id: number
  handle: string
  name: string
  description: string
  color: string
  page: string
  admins: readonly Handle[]
  followers: readonly Handle[]
}>[]

/** Numbers that connpass has not given to an event. */
export const EVENTS = {
  'night-12': {
    url: 'https://sample-lt-night.connpass.com/event/90000012/',
    name: 'しもきた LT ナイト #12',
  },
  'night-11': {
    url: 'https://sample-lt-night.connpass.com/event/90000011/',
    name: 'しもきた LT ナイト #11',
  },
  'make-3': {
    url: 'https://sample-yonayona.connpass.com/event/90000103/',
    name: 'よなよな電子工作 #3',
  },
} as const

export type EventName = keyof typeof EVENTS

/** Talks of an event whose slides are on other sites. The addresses lead nowhere. */
export const OUTSIDE_TALKS = [
  {
    event: 'night-12',
    url: 'https://slides.example/curry',
    title: 'カレーの水分を、毎日はかる',
    presenter: 'いずみ',
  },
  {
    event: 'night-12',
    url: 'https://slides.example/maps',
    title: '地図の余白を読む',
    presenter: 'たくみ',
  },
] as const satisfies readonly Readonly<{
  event: EventName
  url: string
  title: string
  presenter: string
}>[]
