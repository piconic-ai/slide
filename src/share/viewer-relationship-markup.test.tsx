/** @jsxImportSource hono/jsx */
import { DomUtils, parseDocument } from 'htmlparser2'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import * as client from '@barefootjs/client'
import {
  onMount as serverMount,
  onCleanup as serverCleanup,
} from '@barefootjs/hono/client-shim'
import { ViewerFollow } from '../../components/ViewerFollow'
import { ViewerFollow as BuiltFollow } from '@/components/ViewerFollow'
import { ViewerMute } from '../../components/ViewerMute'
import { ViewerMute as BuiltMute } from '@/components/ViewerMute'
import { FOLLOWED_MARK, PLUS_MARK } from '../site/plus-mark'

vi.mock('@barefootjs/client', { spy: true })
// Apply the compiler's actual server lifecycle to the uncompiled component.
beforeEach(() => {
  vi.mocked(client.onMount).mockImplementation(serverMount)
  vi.mocked(client.onCleanup).mockImplementation(serverCleanup)
})
afterEach(() => vi.resetAllMocks())

const slide = '/@bob/talk/3'
const confirm = (path: string) =>
  path + '?' + new URLSearchParams({ handle: 'bob', slide })
const partsOf = (html: string) => {
  const root = DomUtils.getElementsByTagName('span', parseDocument(html))[0]!
  return { root, link: DomUtils.getElementsByTagName('a', root)[0]! }
}

test.each([
  ['can-follow', 'false', PLUS_MARK, false],
  ['following', 'true', FOLLOWED_MARK, false],
  ['muted', 'false', PLUS_MARK, true],
] as const)(
  'F21-AC72: Given the reader’s state is %s, when the viewer opens without hydration, then the “+” is a link to the page that asks first, and says whether it is on',
  (state, pressed, mark, hidden) => {
    const props = {
      state,
      handle: 'bob',
      slide,
      label: '@bob をフォローする',
      backLabel: '@bob をフォローバックする',
      followsYou: true,
    }
    for (const Component of [ViewerFollow, BuiltFollow]) {
      const { root, link } = partsOf((<Component {...props} />).toString())
      expect('hidden' in root.attribs).toBe(hidden)
      expect(link.attribs).toMatchObject({
        class: 'plus',
        role: 'button',
        href: confirm('/follows/new'),
        // Nobody is asked to follow back whom they follow.
        'aria-label': state === 'following' ? props.label : props.backLabel,
        'aria-pressed': pressed,
        'data-viewer-relation': 'follow',
      })
      const path = DomUtils.getElementsByTagName('path', link)[0]
      expect(path?.attribs.d).toBe(mark)
    }
  },
)

test.each([
  ['can-follow', 'Mute'],
  ['following', 'Mute'],
  ['muted', 'Unmute'],
] as const)(
  'Given the reader’s state is %s, when the viewer opens without hydration, then the native link of the menu is “%s” with the right destination',
  (state, label) => {
    const props = {
      state,
      handle: 'bob',
      slide,
      label: 'Mute',
      status: 'Muted',
      release: 'Unmute',
      releaseName: 'Stop muting Bob',
      hint: 'Open confirmation for Bob',
    }
    const active = state === 'muted'
    for (const Component of [ViewerMute, BuiltMute]) {
      const { root, link } = partsOf((<Component {...props} />).toString())
      expect(DomUtils.textContent(link)).toBe(label)
      expect(link.attribs).toMatchObject({
        href: active ? '/settings/blocks#mutes' : confirm('/mutes/new'),
        title: active ? props.releaseName : props.hint,
        'aria-label': active ? props.releaseName : props.label,
        'data-viewer-relation': 'mute',
        'data-muted': String(active),
        'data-mute-href': confirm('/mutes/new'),
      })
      const status = DomUtils.getElementsByTagName('span', root.children)[0]!
      expect('hidden' in status.attribs).toBe(!active)
      expect(DomUtils.textContent(status)).toBe('Muted')
    }
  },
)
