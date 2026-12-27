/** @jsxImportSource hono/jsx */
import { DomUtils, parseDocument } from 'htmlparser2'
import { afterEach, expect, test, vi } from 'vitest'
import * as client from '@barefootjs/client'
import {
  onMount as serverMount,
  onCleanup as serverCleanup,
} from '@barefootjs/hono/client-shim'
import { ViewerAuthorToggle } from '../../components/ViewerAuthorToggle'
import { ViewerAuthorToggle as BuiltToggle } from '@/components/ViewerAuthorToggle'
import type {
  Relationship,
  RelationshipAction,
} from './viewer-relationship-client'

vi.mock('@barefootjs/client', { spy: true })
afterEach(() => vi.resetAllMocks())

const labels = {
  follow: {
    label: 'Follow',
    status: 'Following',
    release: 'Unfollow',
    releaseName: 'Stop following Bob',
  },
  mute: {
    label: 'Mute',
    status: 'Muted',
    release: 'Unmute',
    releaseName: 'Stop muting Bob',
  },
} as const

test.each([
  ['follow', 'can-follow', 'Follow', false],
  ['follow', 'following', 'Following', false],
  ['follow', 'muted', 'Follow', true],
  ['mute', 'can-follow', 'Mute', false],
  ['mute', 'following', 'Mute', false],
  ['mute', 'muted', 'Unmute', false],
] as const)(
  'Given the reader can %s and their state is %s, when the viewer opens without hydration, then the native link is %s with the right destination and accessibility state',
  (
    kind: RelationshipAction,
    state: Relationship,
    label: string,
    hidden: boolean,
  ) => {
    // Apply the compiler's actual server lifecycle to the uncompiled component.
    vi.mocked(client.onMount).mockImplementation(serverMount)
    vi.mocked(client.onCleanup).mockImplementation(serverCleanup)
    const mute = kind === 'mute'
    const active = state === (mute ? 'muted' : 'following')
    const confirm =
      (mute ? '/mutes/new?' : '/follows/new?') +
      new URLSearchParams({ handle: 'bob', slide: '/@bob/talk/3' })
    const props = {
      kind,
      state,
      handle: 'bob',
      slide: '/@bob/talk/3',
      ...labels[kind],
      hint: 'Open confirmation for Bob',
    }
    for (const Component of [ViewerAuthorToggle, BuiltToggle]) {
      const doc = parseDocument((<Component {...props} />).toString())
      const root = DomUtils.getElementsByTagName('span', doc)[0]!
      const link = DomUtils.getElementsByTagName('a', root)[0]!
      expect(DomUtils.textContent(link)).toBe(label)
      expect('hidden' in root.attribs).toBe(hidden)
      expect('hidden' in link.attribs).toBe(hidden)
      expect(link.attribs.href).toBe(
        mute && active ? '/settings/blocks#mutes' : confirm,
      )
      expect(link.attribs['aria-label']).toBe(
        active ? props.releaseName : props.label,
      )
      expect(link.attribs.title).toBe(active ? props.releaseName : props.hint)
      expect(link.attribs['data-viewer-relation']).toBe(kind)
      expect(link.attribs[mute ? 'data-muted' : 'data-following']).toBe(
        String(active),
      )
      if (mute) {
        expect(link.attribs['data-mute-href']).toBe(confirm)
        const status = DomUtils.getElementsByTagName('span', root.children)[0]!
        expect('hidden' in status.attribs).toBe(!active)
        expect(DomUtils.textContent(status)).toBe('Muted')
      }
    }
  },
)
