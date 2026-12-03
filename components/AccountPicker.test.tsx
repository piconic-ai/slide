import { createRoot } from '@barefootjs/client'
import { isValidElement } from 'hono/jsx'
import { afterEach, expect, test, vi } from 'vitest'
import { AccountPicker } from './AccountPicker'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

test('F30-AC77: Given a revised account search, when the older request fails last, Enter confirms the highlighted account from the current results', async () => {
  vi.useFakeTimers()
  const older = Promise.withResolvers<Response>()
  const newer = Promise.withResolvers<Response>()
  const requests: string[] = []
  vi.stubGlobal('fetch', (resource: string) => {
    const query = new URL(resource, 'https://slide.example').searchParams.get(
      'q',
    )!
    requests.push(query)
    return query === 'old' ? older.promise : newer.promise
  })
  const scroll = vi.fn()
  vi.stubGlobal('document', {
    getElementById: () => ({ scrollIntoView: scroll }),
  })
  const { picker, dispose } = createRoot((dispose) => ({
    picker: AccountPicker({
      id: 'moderator',
      lang: 'en',
      label: 'Account',
      submitLabel: 'Appoint',
      searchPath: '/accounts',
    }),
    dispose,
  }))
  try {
    if (!isValidElement(picker)) throw new Error('Missing account picker')
    const input = picker.children
      .filter(isValidElement)
      .find((child) => child.props.role === 'combobox')
    if (!input) throw new Error('Missing account search field')
    const field = { value: 'old' }
    input.props.ref(field)
    await vi.advanceTimersByTimeAsync(300)
    field.value = 'new'
    input.props.onInput({ currentTarget: field, isComposing: false })
    await vi.advanceTimersByTimeAsync(300)
    expect(requests).toEqual(['old', 'new'])
    newer.resolve(
      Response.json(
        ['new-first', 'new-second'].map((handle) => ({
          userId: handle,
          handle,
          name: null,
          avatarUrl: null,
        })),
      ),
    )
    await vi.advanceTimersByTimeAsync(0)
    older.reject(new Error('Old request failed'))
    await vi.advanceTimersByTimeAsync(0)
    const preventDefault = vi.fn()
    input.props.onKeyDown({ key: 'ArrowDown', preventDefault })
    input.props.onKeyDown({ key: 'Enter', preventDefault })
    expect(scroll).toHaveBeenCalledWith({ block: 'nearest' })
    expect(field.value).toBe('@new-second')
    expect(preventDefault).toHaveBeenCalledTimes(2)
  } finally {
    dispose()
  }
})
