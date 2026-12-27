import { createRoot } from '@barefootjs/client'
import { isValidElement } from 'hono/jsx'
import { expect, test, vi } from 'vitest'
import { NoteCard, type NoteCardProps } from './NoteCard'

type Node = {
  tag: unknown
  props: Record<string, unknown>
  children: unknown[]
}

function nodes(node: unknown, found: Node[] = []): Node[] {
  // A mapped list renders as a nested array of elements.
  if (Array.isArray(node)) {
    for (const item of node) nodes(item, found)
    return found
  }
  if (!isValidElement(node)) return found
  const element = node as unknown as Node
  found.push(element)
  for (const child of element.children) nodes(child, found)
  return found
}

function render(overrides: Partial<NoteCardProps> = {}) {
  const props: NoteCardProps = {
    editor: { mode: 'editing' },
    name: 'color',
    color: 'green',
    disabled: false,
    memoLabel: 'Memo',
    placeholder: 'A memo only you can see',
    hasNote: true,
    menuLabels: {
      deleteNote: 'Delete note',
      actions: 'Note actions',
      copy: 'Copy text',
      copied: 'Copied',
      copyFailed: 'Could not copy text',
    },
    copyText: () => 'memo',
    palette: 'Color',
    colorNames: {
      red: 'Red',
      orange: 'Orange',
      yellow: 'Yellow',
      green: 'Green',
      navy: 'Navy',
    },
    memoLength: 0,
    status: 'Saved',
    error: '',
    closeLabel: 'Close',
    closeClass: 'end-close',
    onMemoInput: vi.fn(),
    onMemoBlur: vi.fn(),
    onMemoClick: vi.fn(),
    onMemoKeyDown: vi.fn(),
    onColor: vi.fn(),
    onColorPress: vi.fn(),
    onColorKeyDown: vi.fn(),
    onClose: vi.fn(),
    ...overrides,
  }
  const { tree, dispose } = createRoot((dispose) => ({
    tree: NoteCard(props),
    dispose,
  }))
  return { props, all: nodes(tree), dispose }
}

const byTag = (all: Node[], tag: string) => all.filter((n) => n.tag === tag)
// Hono renders <input> through a function tag, so radios are found by type.
const radiosOf = (all: Node[]) => all.filter((n) => n.props.type === 'radio')
const call = (node: Node | undefined, name: string, event?: unknown) =>
  (node?.props[name] as (event?: unknown) => void)(event)

test('F48-AC71/AC43: Given the shared note card, when its memo, colors and close are used, then each reaches the caller with the event and color', () => {
  const { props, all, dispose } = render()
  try {
    const [memo] = byTag(all, 'textarea')
    const event = new Event('input')
    call(memo, 'onInput', event)
    call(memo, 'onClick', event)
    call(memo, 'onKeyDown', event)
    call(memo, 'onBlur')
    expect(props.onMemoInput).toHaveBeenCalledWith(event)
    expect(props.onMemoClick).toHaveBeenCalledWith(event)
    expect(props.onMemoKeyDown).toHaveBeenCalledWith(event)
    expect(props.onMemoBlur).toHaveBeenCalledOnce()

    const radios = radiosOf(all)
    expect(radios.map((radio) => radio.props.value)).toEqual([
      'red',
      'orange',
      'yellow',
      'green',
      'navy',
    ])
    expect(radios.map((radio) => radio.props.name)).toEqual(
      Array(5).fill('color'),
    )
    call(radios[4], 'onClick', event)
    call(radios[4], 'onKeyDown', event)
    call(byTag(all, 'label')[4], 'onPointerDown', event)
    expect(props.onColor).toHaveBeenCalledWith(event, 'navy')
    expect(props.onColorKeyDown).toHaveBeenCalledWith(event)
    expect(props.onColorPress).toHaveBeenCalledWith(event)

    const close = all.find((n) => n.props['aria-label'] === 'Close')
    expect(close?.props['aria-label']).toBe('Close')
    call(close, 'onClick')
    expect(props.onClose).toHaveBeenCalledOnce()
  } finally {
    dispose()
  }
})

test('F48-AC71: Given a caller without the optional handlers, when the memo and colors are used, then nothing throws', () => {
  const { all, dispose } = render({
    onMemoClick: undefined,
    onMemoKeyDown: undefined,
    onColorPress: undefined,
    onColorKeyDown: undefined,
  })
  try {
    const event = new Event('click')
    const [memo] = byTag(all, 'textarea')
    expect(() => call(memo, 'onClick', event)).not.toThrow()
    expect(() => call(memo, 'onKeyDown', event)).not.toThrow()
    expect(() =>
      call(byTag(all, 'label')[0], 'onPointerDown', event),
    ).not.toThrow()
    expect(() => call(radiosOf(all)[0], 'onKeyDown', event)).not.toThrow()
  } finally {
    dispose()
  }
})

test('F48-AC61: Given a memo at 90% of the limit or less, when drawn, then there is no count to take space in the row', () => {
  for (const memoLength of [0, 270]) {
    const { all, dispose } = render({ memoLength })
    try {
      expect(
        all.some((n) =>
          String(n.props.className ?? '').startsWith('note-count'),
        ),
      ).toBe(false)
    } finally {
      dispose()
    }
  }
})

test.each([
  [271, '271/300', 'note-count'],
  [300, '300/300', 'note-count note-count-full'],
  [305, '305/300', 'note-count note-count-full'],
])(
  'F48-AC61: Given a memo of %i characters, when drawn, then the count is %j with class %j',
  (memoLength, text, className) => {
    const { all, dispose } = render({ memoLength })
    try {
      const count = all.find((n) =>
        String(n.props.className ?? '').startsWith('note-count'),
      )
      expect(count?.props.className).toBe(className)
      expect((count?.children as unknown[]).flat(Infinity).join('')).toBe(text)
    } finally {
      dispose()
    }
  },
)

test.each([false, true])(
  'Given hasNote=%s, saved notes expose Copy followed by Delete',
  (hasNote) => {
    const onDelete = vi.fn()
    const { all, dispose } = render({ hasNote, onDelete })
    try {
      const items = all.filter((node) => node.props.role === 'menuitem')
      expect(items.map((node) => node.children.flat(Infinity).at(-1))).toEqual(
        hasNote ? ['Copy text', 'Delete note'] : [],
      )
      if (hasNote) {
        call(items[1], 'onClick')
        expect(onDelete).toHaveBeenCalledOnce()
      }
    } finally {
      dispose()
    }
  },
)

const page = { label: 'Open the page', href: '/@alice/talk/2' }

test('F48-AC78 F48-AC95: Given a list note in preview, when Edit text is selected, then it requests editing, and its page is a link before the deletion', () => {
  const onEdit = vi.fn()
  const { all, dispose } = render({
    editor: { mode: 'preview', editLabel: 'Edit text', onEdit, page },
  })
  try {
    const items = all.filter((node) => node.props.role === 'menuitem')
    expect(items.map((node) => node.children.flat(Infinity).at(-1))).toEqual([
      'Edit text',
      'Copy text',
      'Open the page',
      'Delete note',
    ])
    expect(items[2].props.href).toBe('/@alice/talk/2')
    call(items[0], 'onClick')
    expect(onEdit).toHaveBeenCalledOnce()
  } finally {
    dispose()
  }
})

test('F48-AC78: Given a list note being edited, when its menu is rendered, then only Copy and Delete follow the colors', () => {
  const { all, dispose } = render({
    editor: { mode: 'editing' },
  })
  try {
    expect(
      all
        .filter((node) => node.props.role === 'menuitem')
        .map((node) => node.children.flat(Infinity).at(-1)),
    ).toEqual(['Copy text', 'Delete note'])
  } finally {
    dispose()
  }
})

test('F48-AC77: Given a list note in preview, when its menu opens and a color is chosen, then the selected color reaches the caller', () => {
  const { all, props, dispose } = render({
    editor: { mode: 'preview', editLabel: 'Edit text', onEdit: vi.fn(), page },
  })
  vi.stubGlobal('document', new EventTarget())
  try {
    call(
      all.find((node) => node.props.className === 'note-actions-trigger'),
      'onClick',
    )
    const click = new Event('click')
    call(radiosOf(all)[0], 'onClick', click)
    expect(props.onColor).toHaveBeenCalledExactlyOnceWith(click, 'red')
  } finally {
    dispose()
    vi.unstubAllGlobals()
  }
})
