import { describe, expect, it } from 'vitest'
import type { Handle } from '../share/handle'
import { newCommunitiesBody } from './list-page'

const flat = async (markup: unknown) =>
  String(await markup).replace(/\s+/g, ' ')

describe('newCommunitiesBody', () => {
  const listed = [
    {
      id: 7,
      handle: 'kanagawapm' as Handle,
      name: 'Kanagawa.pm',
      logoAt: null,
    },
  ]
  const reader = {
    kind: 'member',
    userId: '1',
    following: new Set<number>(),
  } as const

  it.each([
    [1, 0, 'コミュニティは、まだありません。', []],
    [1, 1, null, []],
    [1, 51, null, ['next:/communities?page=2']],
    [2, 51, null, ['prev:/communities']],
    [
      9,
      51,
      'このページには、コミュニティがありません。',
      ['prev:/communities?page=2'],
    ],
  ] as const)(
    'F30-AC47: Given page %i of %i communities, When the list is drawn, Then it says %s and links %j',
    async (page, total, note, links) => {
      const communities = note === null ? listed : []
      const html = await flat(
        newCommunitiesBody({ communities, reader, page, total }, 'ja'),
      )
      if (note) expect(html).toContain(note)
      const found = [...html.matchAll(/rel="(prev|next)" href="([^"]+)"/g)].map(
        (match) => `${match[1]}:${match[2]}`,
      )
      expect(found).toEqual(links)
    },
  )
})
