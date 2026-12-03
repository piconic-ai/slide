import { describe, expect, it, vi } from 'vitest'
import { uploadResourcePolicy } from './content-policy'
import { receiptClient } from './receipt-client'
import { receiptText } from './receipt-text'

const text = receiptText.en
const receipt = { deploymentId: 'deck 1', credential: 'private-key' }
const ready = { deploymentId: receipt.deploymentId, state: 'ready', files: [] }
function setup() {
  const show = vi.fn()
  const deployment = { value: receipt.deploymentId }
  const credential = { value: receipt.credential }
  const frame = { srcdoc: '', removeAttribute: vi.fn() }
  const controls = () => ({ deployment, credential, frame })
  const send = vi.fn<typeof fetch>()
  return {
    client: receiptClient(text, controls, show, send),
    show,
    deployment,
    credential,
    frame,
    send,
  }
}

describe('private upload receipt interactions', () => {
  it('loads the receipt file and retrieves its status with the credential only in the header', async () => {
    const { client, deployment, credential, send, show } = setup()
    deployment.value = ''
    credential.value = ''
    send.mockResolvedValueOnce(Response.json(ready))
    await client.loadFile({ text: async () => JSON.stringify(receipt) })
    expect(deployment.value).toBe(receipt.deploymentId)
    expect(credential.value).toBe(receipt.credential)
    expect(send).toHaveBeenCalledWith('/api/uploads/deck%201', {
      cache: 'no-store',
      signal: expect.any(AbortSignal),
      headers: { Authorization: 'Bearer private-key' },
    })
    expect(show.mock.calls.map(([view]) => view.message)).toEqual([
      text.prompt,
      text.script.checking,
      JSON.stringify(ready, null, 2),
    ])
  })

  it.each([
    '',
    'null',
    '{}',
    '{"deploymentId":7}',
    '{"deploymentId":" ", "credential":"secret"}',
    '{"deploymentId":"id","credential":7}',
    '{"deploymentId":"id","credential":" "}',
  ])(
    'keeps both fields intact and makes no request for invalid file %j',
    async (contents) => {
      const { client, show, deployment, credential, send } = setup()
      await client.loadFile({ text: async () => contents })
      expect(show).toHaveBeenLastCalledWith({ message: text.script.badReceipt })
      expect(deployment.value).toBe(receipt.deploymentId)
      expect(credential.value).toBe(receipt.credential)
      expect(send).not.toHaveBeenCalled()
    },
  )

  it('prompts for missing credentials before making a preview request', async () => {
    const { client, show, send, credential } = setup()
    credential.value = ''
    await client.request('preview')
    expect(show).toHaveBeenLastCalledWith({ message: text.prompt })
    expect(send).not.toHaveBeenCalled()
  })

  it('shows a server error and permits a subsequent preview in the restricted frame', async () => {
    const { client, send, show, frame } = setup()
    const denied = { error: 'Invalid credential' }
    send.mockResolvedValueOnce(Response.json(denied, { status: 401 }))
    await client.request('status')
    expect(show).toHaveBeenLastCalledWith({
      message: JSON.stringify(denied, null, 2),
    })
    send.mockResolvedValueOnce(
      new Response('<h1>slide</h1>', {
        headers: { 'Content-Type': 'text/html; charset=utf-8' },
      }),
    )
    await client.request('preview')
    expect(send.mock.calls[1]?.[0]).toBe(
      '/api/uploads/deck%201/content/index.html',
    )
    expect(show).toHaveBeenLastCalledWith({
      message: '',
      preview:
        '<!doctype html><meta http-equiv="Content-Security-Policy" content="' +
        uploadResourcePolicy +
        '"><h1>slide</h1>',
    })
    expect(frame.srcdoc).toContain('<h1>slide</h1>')
    client.reset()
    expect(frame.removeAttribute).toHaveBeenLastCalledWith('srcdoc')
  })

  it.each([
    null,
    { ...ready, deploymentId: 'other' },
    { ...ready, state: 2 },
    { ...ready, files: null },
  ])('does not present malformed status %j as a receipt', async (data) => {
    const { client, send, show } = setup()
    send.mockResolvedValueOnce(Response.json(data))
    await client.request('status')
    expect(show).toHaveBeenLastCalledWith({ message: text.script.offline })
  })

  it.each([
    new Response(null, {
      status: 403,
      headers: { 'Content-Type': 'text/html' },
    }),
    new Response(null),
    Response.json({ error: 'missing' }),
  ])('rejects unsuccessful or non-HTML previews', async (response) => {
    const { client, send, show } = setup()
    send.mockResolvedValueOnce(response)
    await client.request('preview')
    expect(show).toHaveBeenLastCalledWith({
      message: text.script.previewFailed,
    })
  })

  it.each(['resolve', 'reject'] as const)(
    'ignores a superseded preview when its interrupted request settles (%s)',
    async (settle) => {
      const { client, send, show } = setup()
      const slow = Promise.withResolvers<Response>()
      send
        .mockReturnValueOnce(slow.promise)
        .mockResolvedValueOnce(Response.json(ready))
      const preview = client.request('preview')
      const signal = send.mock.calls[0]![1]!.signal!
      await client.request('status')
      expect(signal.aborted).toBe(true)
      const updates = show.mock.calls.length
      if (settle === 'resolve')
        slow.resolve(
          new Response('old', { headers: { 'content-type': 'text/html' } }),
        )
      else slow.reject(new Error('aborted'))
      await preview
      expect(show).toHaveBeenCalledTimes(updates)
      expect(show).toHaveBeenLastCalledWith({
        message: JSON.stringify(ready, null, 2),
      })
    },
  )

  it.each(['resolve', 'reject'] as const)(
    'does not restore an old file or its error after selection is cleared (%s)',
    async (settle) => {
      const { client, send, show, deployment, credential } = setup()
      const slow = Promise.withResolvers<string>()
      const loading = client.loadFile({ text: () => slow.promise })
      await client.loadFile(undefined)
      const updates = show.mock.calls.length
      if (settle === 'resolve')
        slow.resolve(
          JSON.stringify({
            deploymentId: 'superseded',
            credential: 'discarded',
          }),
        )
      else slow.reject(new Error('cannot read'))
      await loading
      expect(show).toHaveBeenCalledTimes(updates)
      expect(deployment.value).toBe(receipt.deploymentId)
      expect(credential.value).toBe(receipt.credential)
      expect(send).not.toHaveBeenCalled()
    },
  )

  it('ignores an in-flight result when the component unmounts', async () => {
    const { client, send, show } = setup()
    const slow = Promise.withResolvers<Response>()
    send.mockReturnValueOnce(slow.promise)
    const loading = client.request('status')
    client.cancel()
    slow.resolve(Response.json(ready))
    await loading
    expect(show).toHaveBeenCalledTimes(1)
    expect(send.mock.calls[0]![1]!.signal!.aborted).toBe(true)
  })
})
