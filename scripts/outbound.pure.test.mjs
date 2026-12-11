import { describe, expect, it } from 'vitest'
import { outboundUses } from './outbound.mjs'

describe('outboundUses', () => {
  it.each([
    ['a call to the global fetch', 'await fetch(url)', ['fetch']],
    [
      'a call through the global object',
      'await globalThis.fetch(url)',
      ['fetch'],
    ],
    [
      'the global fetch passed on as a value',
      'const send = self.fetch',
      ['fetch'],
    ],
    ['a browser call', "await window.fetch('/api')", ['fetch']],
    ['a call that is returned', 'return fetch(url)', ['fetch']],
    [
      'the global fetch as a default',
      'function send(request, transport = fetch) {}',
      ['fetch'],
    ],
    ['the global fetch handed on', 'const net = { fetch }', ['fetch']],
    [
      'a transport that wraps the global fetch',
      'const net = { fetch: (request) => fetch(request) }',
      ['fetch'],
    ],
    [
      'a remote key set',
      "import { createRemoteJWKSet } from 'jose'\ncreateRemoteJWKSet(new URL(u))",
      ['remote-keys'],
    ],
    [
      'raw sockets',
      "import { connect } from 'cloudflare:sockets'",
      ['sockets'],
    ],
    [
      'raw sockets loaded on demand',
      "const { connect } = await import('cloudflare:sockets')",
      ['sockets'],
    ],
  ])('Given %s, then it is a request', (_, source, uses) => {
    expect(outboundUses('src/x/a-client.ts', source)).toEqual(uses)
  })

  it.each([
    ['a binding', 'await env.ASSETS.fetch(request)'],
    ['an app', 'return app.fetch(request, env, ctx)'],
    [
      'an entrypoint method',
      'class A { async fetch(request: Request) { return new Response() } }',
    ],
    [
      'an interface member',
      'type T = { fetch(request: Request): Promise<Response> }',
    ],
    ['a comment', '// fetch(url) is not used here'],
    [
      'the type of fetch',
      'type Send = typeof fetch\nfunction s(send: typeof fetch) {}',
    ],
    ['a string', "const help = 'call fetch(url)'"],
    [
      'a call to the file’s own fetch function',
      'async function fetch(r: Request) { return r }\nfetch(request)',
    ],
  ])('Given %s, then it is not a request', (_, source) => {
    expect(outboundUses('src/x/a.ts', source)).toEqual([])
  })

  it('Given TSX, then a call inside an element is still read', () => {
    expect(
      outboundUses(
        'src/x/a.tsx',
        'const A = () => <button onClick={() => fetch("/x")} />',
      ),
    ).toEqual(['fetch'])
  })
})
