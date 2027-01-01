/** Invented people. The one who looks at the place is signed in as the first. */
export const PEOPLE = [
  {
    id: '910001',
    handle: 'yuzu',
    name: 'ゆず',
    bio: '人前で話すのが苦手なまま、話しています。色と、短い言葉が好きです。',
    location: '東京',
    face: true,
  },
  {
    id: '910002',
    handle: 'mio',
    name: 'みお',
    bio: '気になったことを、測りつづける人です。',
    location: '下北沢',
    face: true,
  },
  {
    id: '910003',
    handle: 'rin',
    name: 'りん',
    bio: null,
    location: null,
    // Shown by the initial.
    face: false,
  },
  {
    id: '910004',
    handle: 'haru',
    name: 'はる',
    bio: 'I write small tools, and slides about them.',
    location: '京都',
    face: true,
  },
  {
    id: '910005',
    handle: 'sora',
    name: 'そら',
    bio: '猫 2 匹と、はんだごてと暮らしています。',
    location: null,
    face: true,
  },
  {
    id: '910006',
    handle: 'nagi',
    name: 'なぎ',
    bio: '勉強会を開く側です。',
    location: '大阪',
    face: true,
  },
] as const

export type Handle = (typeof PEOPLE)[number]['handle']

/** Who the place is looked at as. */
export const AUTHOR = PEOPLE[0]

export const idOf = (handle: Handle) =>
  PEOPLE.find((person) => person.handle === handle)!.id
