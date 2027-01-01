import type { Handle } from './people'

// Every address is on a name that is kept free of sites, so a link leads nowhere.

export const COMMUNITIES = [
  {
    id: 1,
    handle: 'shimokita-lt',
    name: 'しもきた LT ナイト',
    description: 'HTML でスライドを作る人の集まりです。',
    color: 'green',
    page: 'https://shimokita-lt.example/',
    admins: ['yuzu', 'nagi'],
    followers: ['yuzu', 'mio', 'rin'],
  },
  {
    id: 2,
    handle: 'yonayona-make',
    name: 'よなよな電子工作',
    description: '夜に、はんだごてを持ちよる会です。',
    color: 'navy',
    page: 'https://yonayona-make.example/',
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

export const EVENTS = {
  'night-12': {
    url: 'https://shimokita-lt.example/night/12/',
    name: 'しもきた LT ナイト #12',
  },
  'night-11': {
    url: 'https://shimokita-lt.example/night/11/',
    name: 'しもきた LT ナイト #11',
  },
  'make-3': {
    url: 'https://yonayona-make.example/night/3/',
    name: 'よなよな電子工作 #3',
  },
} as const

export type EventName = keyof typeof EVENTS

/** Talks of an event whose slides are on other sites. */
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
