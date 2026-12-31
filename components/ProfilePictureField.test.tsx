import { createRoot } from '@barefootjs/client'
import { isValidElement, type JSXNode } from 'hono/jsx'
import { afterEach, expect, test, vi } from 'vitest'
import { ProfilePictureField } from './ProfilePictureField'

const labels = {
  initial: 'P',
  imageUrl: '/avatars/owner',
  uploaded: true,
  useGravatar: true,
  savedGravatar: true,
  heading: 'Profile picture',
  pick: 'Choose',
  remove: 'Remove',
  gravatar: 'Use Gravatar',
  note: 'Square PNG',
  choice: {
    unsupported: 'Unsupported',
    tooLarge: 'Too large',
    tooWide: 'Too wide',
    unreadable: 'Unreadable',
    cannotShrink: 'Cannot resize',
    noScript: 'Enable scripts',
  },
  notice: { kind: 'success', message: 'Saved' } as const,
}

function pictureInput(node: JSXNode): JSXNode | undefined {
  if (node.props.name === 'picture') return node
  for (const child of node.children) {
    if (isValidElement(child)) {
      const field = pictureInput(child)
      if (field) return field
    }
  }
}

afterEach(() => vi.unstubAllGlobals())

test('Given a submitted native form, only a canceled submit or a restored page admits another choice', async () => {
  const host = new EventTarget()
  vi.stubGlobal('window', host)
  const form = new EventTarget()
  const giveUp = new EventTarget()
  const input = {
    form,
    closest: () => ({ querySelector: () => giveUp }),
    isConnected: true,
    files: [new File(['GIF89a'], 'new.gif', { type: 'image/gif' })],
    value: 'new.gif',
  }
  const { node, dispose } = createRoot((dispose) => ({
    node: ProfilePictureField(labels),
    dispose,
  }))
  if (!isValidElement(node)) throw new Error('Missing picture group')
  const field = pictureInput(node)!
  field.props.ref(input)
  const choose = () => field.props.onChange({ currentTarget: input })
  const submit = () => {
    if (form.dispatchEvent(new Event('submit', { cancelable: true }))) {
      form.dispatchEvent(new Event('formdata'))
    }
  }
  const restore = (persisted: boolean) =>
    host.dispatchEvent(Object.assign(new Event('pageshow'), { persisted }))

  submit()
  restore(false)
  choose()
  await new Promise<void>((done) => setTimeout(done, 0))
  expect(input.value).toBe('new.gif')

  host.dispatchEvent(new Event('pagehide'))
  expect(input.value).toBe('')
  restore(true)
  input.value = 'new.gif'
  choose()
  await vi.waitFor(() => expect(input.value).toBe(''))

  form.addEventListener('submit', (event) => event.preventDefault(), {
    once: true,
  })
  submit()
  await Promise.resolve()
  input.value = 'new.gif'
  choose()
  await vi.waitFor(() => expect(input.value).toBe(''))

  // Giving up the line gives up the picture that is still being looked at (F28-AC129).
  input.value = 'new.gif'
  choose()
  giveUp.dispatchEvent(new Event('click'))
  expect(input.value).toBe('')

  dispose()
  input.value = 'left.gif'
  giveUp.dispatchEvent(new Event('click'))
  host.dispatchEvent(new Event('pagehide'))
  expect(input.value).toBe('left.gif')
})
