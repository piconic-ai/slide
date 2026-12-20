import { describe, expect, it } from 'vitest'
import { routeOf } from './shared'

// The keys come from the generated table, so these tests use the routes that
// src/routes/mutes/ and src/routes/view/ define.

describe('routeOf', () => {
  it('Given a wildcard with multiple segments, when building a URL, then each segment is escaped separately', () => {
    expect(
      routeOf('GET /view/*', {
        params: { '*': 'a b/c?d#e/%2F' },
        query: { page: '1' },
      }),
    ).toBe('/view/a%20b/c%3Fd%23e/%252F?page=1')
  })

  it('Given an empty wildcard, when building a URL, then it fails', () => {
    expect(() => routeOf('GET /view/*', { params: { '*': '' } })).toThrow(
      /non-empty/,
    )
  })

  it('Given a route without parameters, when asked, then it is the path', () => {
    expect(routeOf('POST /mutes')).toBe('/mutes')
  })

  it('Given a route with a parameter, when it is given, then the path has it', () => {
    expect(
      routeOf('POST /mutes/:handle/release', { params: { handle: 'bob' } }),
    ).toBe('/mutes/bob/release')
  })

  it('Given a parameter with characters that are special in a path, when asked, then they are escaped', () => {
    expect(
      routeOf('POST /mutes/:handle/release', { params: { handle: 'a/b?c#d' } }),
    ).toBe('/mutes/a%2Fb%3Fc%23d/release')
  })

  it('Given a query, when asked, then it is added and escaped', () => {
    expect(
      routeOf('GET /mutes/new', {
        query: { handle: 'bob', slide: '/@bob/talk?x=1&y=2' },
      }),
    ).toBe('/mutes/new?handle=bob&slide=%2F%40bob%2Ftalk%3Fx%3D1%26y%3D2')
  })

  it('Given an empty query, when asked, then no question mark is added', () => {
    expect(routeOf('GET /mutes/new', { query: {} })).toBe('/mutes/new')
  })

  it('Given a missing parameter that the type should have refused, when asked, then it fails loudly', () => {
    const release = routeOf as (key: string, options?: object) => string
    expect(() => release('POST /mutes/:handle/release')).toThrow(
      /needs the parameter handle/,
    )
  })
})

// These lines are checked by tsc, not by Vitest.
function typeChecks() {
  // @ts-expect-error A wildcard requires a value.
  routeOf('GET /view/*')
  // @ts-expect-error The wildcard key is '*'.
  routeOf('GET /view/*', { params: { rest: 'a/b' } })
  // @ts-expect-error The route does not exist.
  routeOf('GET /mutes/missing')
  // @ts-expect-error The parameter is required.
  routeOf('POST /mutes/:handle/release')
  // @ts-expect-error Another parameter name.
  routeOf('POST /mutes/:handle/release', { params: { name: 'bob' } })
  // @ts-expect-error This route has no parameters.
  routeOf('POST /mutes', { params: { handle: 'bob' } })
}
void typeChecks
