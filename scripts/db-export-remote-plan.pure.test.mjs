import { describe, expect, it, vi } from 'vitest'
import { exportBody, nextStep, pollExport } from './db-export-remote-plan.mjs'

const tables = ['decks', 'slides']
const leave = ['auth_user']
const selection = { tables, leave }
const body = { output_format: 'polling', dump_options: { tables } }
const url = 'https://example.test/export.sql?signature=secret123'
const success = (result) => ({ success: true, result })
const done = success({ status: 'complete', result: { signed_url: url } })
const active = (at_bookmark) => success({ status: 'active', at_bookmark })

describe('exportBody', () => {
  it('Given allowed tables, When starting, Then only the table selection is sent in dump options', () => {
    expect(exportBody(selection)).toStrictEqual(body)
  })

  it('Given a bookmark, When resuming, Then the request includes it', () => {
    expect(exportBody({ ...selection, bookmark: 'first' })).toStrictEqual({
      ...body,
      current_bookmark: 'first',
    })
  })

  it.each([
    [[], /^refusing to export:/],
    [['decks', 'decks'], /^refusing to export:.*decks/],
    [['decks', 'auth_user'], /^refusing to export:.*auth_user/],
    [['decks', 'AUTH_USER'], /^refusing to export:.*AUTH_USER/],
    [['decks', 'Decks'], /^refusing to export:.*Decks/],
    [['decks', ''], /^refusing to export:/],
    [['decks', null], /^refusing to export:/],
    [['decks', 3], /^refusing to export:/],
  ])(
    'Given tables %j, When building the request, Then it is refused',
    (tables, reason) => {
      expect(() => exportBody({ tables, leave })).toThrow(reason)
    },
  )
})

describe('nextStep', () => {
  it('Given a complete HTTPS export, When read, Then its URL is returned', () => {
    expect(nextStep(done)).toEqual({ kind: 'done', url })
  })

  it('Given an active bookmark, When read, Then it is polled', () => {
    expect(nextStep(active('first'))).toEqual({
      kind: 'poll',
      bookmark: 'first',
    })
  })

  it.each([
    null,
    'error',
    [],
    active(undefined),
    active(''),
    success({ status: 'complete', at_bookmark: 'stale' }),
    success({
      status: 'complete',
      result: { signed_url: url.replace('https:', 'http:') },
    }),
  ])(
    'Given unusable response %#, When read, Then it is a failure',
    (response) => {
      const step = nextStep(response)
      expect(step.kind).toBe('failed')
      expect(step.reason).not.toContain('secret123')
    },
  )

  it('Given two API errors, When read, Then their messages are joined and URLs redacted', () => {
    expect(
      nextStep({
        ...done,
        success: false,
        errors: [{ message: 'Access denied.' }, { message: 'Expired: ' + url }],
      }),
    ).toEqual({
      kind: 'failed',
      reason: 'Access denied.; Expired: [redacted]',
    })
  })

  it('Given an error status, When read, Then its message is returned without the URL', () => {
    expect(
      nextStep(
        success({
          status: 'error',
          error: 'Expired: ' + url,
          at_bookmark: 'stale',
        }),
      ),
    ).toEqual({
      kind: 'failed',
      reason: 'Expired: [redacted]',
    })
  })
})

describe('pollExport', () => {
  function options(...responses) {
    return {
      ...selection,
      maxPolls: responses.length,
      post: vi.fn(() => responses.shift()),
      sleep: vi.fn(),
    }
  }

  it('Given immediate completion, When exporting, Then one post suffices', async () => {
    const args = options(done)
    await expect(pollExport(args)).resolves.toEqual({ url })
    expect(args.post.mock.calls).toStrictEqual([[body]])
    expect(args.sleep).not.toHaveBeenCalled()
  })

  it('Given two bookmarks, When the third post finishes, Then each retry uses the preceding bookmark', async () => {
    const args = options(active('one'), active('two'), done)
    await expect(pollExport(args)).resolves.toEqual({ url })
    expect(args.post.mock.calls).toStrictEqual([
      [body],
      [{ ...body, current_bookmark: 'one' }],
      [{ ...body, current_bookmark: 'two' }],
    ])
    expect(args.sleep).toHaveBeenCalledTimes(2)
  })

  it('Given an export error, When polling, Then its reason is thrown', async () => {
    await expect(
      pollExport(
        options(success({ status: 'error', error: 'Access denied.' })),
      ),
    ).rejects.toThrow('export failed: Access denied.')
  })

  it('Given an active final response, When the budget runs out, Then polling stops', async () => {
    const args = options(active('one'), active('two'))
    await expect(pollExport(args)).rejects.toThrow(
      'export did not finish after 2 polls',
    )
    expect(args.post).toHaveBeenCalledTimes(2)
    expect(args.sleep).toHaveBeenCalledTimes(1)
  })

  it('Given an excluded table, When exporting, Then it is refused before posting', async () => {
    const args = options(done)
    await expect(
      pollExport({ ...args, tables: ['auth_user'] }),
    ).rejects.toThrow(/^refusing to export:.*auth_user/)
    expect(args.post).not.toHaveBeenCalled()
  })
})
