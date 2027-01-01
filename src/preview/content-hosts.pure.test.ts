import { expect, test } from 'vitest'
import { contentDomain, everyVersion, hostEnding } from './content-hosts'

test.each([
  ['https:', 'slides.example', '.slides.example', 'slides.example'],
  ['http:', 'localhost:8794', '.localhost:8794', 'localhost:8794'],
  [
    'https:',
    '*-preview.slides.example',
    '-preview.slides.example',
    'slides.example',
  ],
])(
  'PRV-AC5: Given the content origin %s//%s, When the hosts under it are named, Then they end with %s and a policy names all of %s',
  (protocol, host, ending, domain) => {
    const base = { protocol, host }
    expect(hostEnding(base)).toBe(ending)
    expect(contentDomain(base)).toBe(domain)
    expect(everyVersion(base)).toBe(`${protocol}//*.${domain}`)
  },
)
