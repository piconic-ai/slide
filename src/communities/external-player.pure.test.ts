import { expect, test } from 'vitest'
import { docswellPlayerUrl, parsePlayerUrl } from './external-player'

const id = '0123456789abcdef0123456789abcdef'
const speakerDeck = `https://speakerdeck.com/player/${id}`
const docswell = 'https://www.docswell.com/slide/ZPG341/embed'

test('F46-AC15: Given a supported player URL, When it is checked, Then its service and URL are returned', () => {
  expect(parsePlayerUrl(speakerDeck)).toEqual({
    ok: true,
    service: 'speakerdeck',
    url: speakerDeck,
  })
  expect(parsePlayerUrl(docswell)).toEqual({
    ok: true,
    service: 'docswell',
    url: docswell,
  })
})

test.each([
  '',
  `http://speakerdeck.com/player/${id}`,
  `https://speakerdeck.com.example.org/player/${id}`,
  `https://speakerdeck.com:444/player/${id}`,
  `https://user:secret@speakerdeck.com/player/${id}`,
  `https://speakerdeck.com/player/${id.toUpperCase()}`,
  `https://speakerdeck.com/player/${id.slice(1)}`,
  `https://speakerdeck.com/other/../player/${id}`,
  speakerDeck + '?page=2',
  speakerDeck + '#',
  'https://docswell.com/slide/ZPG341/embed',
  'https://www.docswell.com/slide/zpg341/embed',
  'https://www.docswell.com/slide/ZPG3412/embed',
  docswell + '/',
])(
  'F46-AC15: Given %j, When a player is requested, Then the address is refused with a reason',
  (value) => {
    expect(parsePlayerUrl(value)).toEqual({
      ok: false,
      reason: 'unsupported_player_url',
    })
  },
)

test.each([
  [
    'http://www.docswell.com/s/org-net_Araki/ZPG341-company_profile_org',
    docswell,
  ],
  ['http://docswell.com/s/org-net_Araki/ZPG341-company_profile_org', docswell],
  [
    'https://www.docswell.com/s/org-net_Araki/ZPG341-company_profile_org',
    docswell,
  ],
  [
    'https://docswell.com/s/ku-suke/LK7J5V-hello-docswell?ref=meetup#p2',
    'https://www.docswell.com/slide/LK7J5V/embed',
  ],
])(
  'F46-AC15: Given Docswell slide %s, When its player is derived, Then only its slide ID enters the player URL',
  (slide, player) => {
    expect(docswellPlayerUrl(slide)).toBe(player)
  },
)

test.each([
  'not a URL',
  'https://slides.example/s/author/ZPG341-talk',
  'http://docswell.com:8080/s/author/ZPG341-talk',
  'ftp://docswell.com/s/author/ZPG341-talk',
  'https://user@docswell.com/s/author/ZPG341-talk',
  'https://docswell.com/s/author/ZPG341',
  'https://docswell.com/s/author/ZPG341-',
  'https://docswell.com/s/author/ZPG341-talk/other',
])(
  'F46-AC15: Given unsupported slide %s, When its player is derived, Then it remains a link',
  (slide) => {
    expect(docswellPlayerUrl(slide)).toBeNull()
  },
)
