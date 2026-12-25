/** @jsxImportSource hono/jsx */
import { DomUtils, parseDocument } from 'htmlparser2'
import { expect, test } from 'vitest'
import { DropZone } from '../../components/DropZone'
import { DropZone as BuiltZone } from '@/components/DropZone'
import { DROP_ACCEPT } from './accept'

test.each(['upload', 'home', 'first', 'list', 'replace'] as const)(
  'the initial %s upload entrance exposes the same accessible file control in the source and compiled page',
  (placement) => {
    const title = 'Add your slides'
    for (const Component of [DropZone, BuiltZone]) {
      const root = parseDocument(
        (
          <Component
            lang="en"
            placement={placement}
            title={title}
            note="Select HTML or ZIP"
            slug={placement === 'replace' ? 'team' : undefined}
          />
        ).toString(),
      )
      const zone = DomUtils.getElementsByTagName('section', root)[0]!
      expect(zone.attribs['data-drop-zone']).toBe(
        placement === 'replace' ? 'replace' : 'new',
      )
      const heading = DomUtils.findOne(
        (el) => 'data-drop-title' in el.attribs,
        zone.children,
      )!
      // The other pages have a heading of their own above the frame.
      expect(heading.name).toBe(placement === 'home' ? 'h1' : 'p')
      expect(DomUtils.textContent(heading)).toBe(title)
      const input = DomUtils.getElementsByTagName('input', zone)[0]!
      expect(input.attribs.accept).toBe(DROP_ACCEPT)
      expect(input.attribs.type).toBe('file')
      expect(input.attribs['aria-label']).toBe('Choose a file')
      const button = DomUtils.getElementsByTagName('button', zone)[0]!
      expect(button.attribs).toHaveProperty('disabled')
      expect(DomUtils.textContent(button).trim()).toBe('Choose a file')
      expect(
        DomUtils.findOne(
          (el) => el.attribs.role === 'alert' || el.attribs.role === 'status',
          zone.children,
        ),
      ).toBeNull()
    }
  },
)
