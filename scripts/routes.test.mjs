import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { loadRoutes, run } from './routes.mjs'

describe('node scripts/routes.mjs', () => {
  it('Given the repository, when the routes are listed, then they are the rows of the generated route table, in its order', () => {
    const table = readFileSync('src/app/route-table.gen.ts', 'utf8')
    const rows = [
      ...table.matchAll(
        /\{\s*app: '(\w+)',\s*method: '(\w+)',\s*path: '([^']+)'/g,
      ),
    ].map(([, app, method, path]) => `${app} ${method} ${path}`)
    expect(
      loadRoutes().map((route) => `${route.app} ${route.method} ${route.path}`),
    ).toEqual(rows)
  })

  it('Given a route, when it is opened, then its handler is printed with line numbers', () => {
    const text = run(['--open', 'POST /mutes/:handle/release'])
    expect(text).toContain('src/routes/mutes/[handle]/release.post.ts')
    expect(text).toMatch(/\n1\t/)
    expect(text).toContain('defineHandler')
  })

  it('Given a path that two apps answer, when it is opened, then the apps are listed, and --app picks one', () => {
    expect(() => run(['--open', 'GET /'])).toThrow(/--app/)
    expect(run(['--open', 'GET /', '--app', 'operator'])).toContain(
      'src/routes/@operator/index.get.ts',
    )
  })

  it('Given a route that exists, when what uses it is asked, then the routeOf calls are listed', () => {
    expect(run(['--uses', 'POST /mutes/:handle/release'])).toMatch(
      /routeOf\(\) calls:\n {2}\S+\n {4}\d+: .*routeOf\('POST \/mutes\/:handle\/release'/,
    )
  })

  it('Given a path with no route, when what uses it is asked, then the missing route is said and the search is still made', () => {
    expect(run(['--uses', '/no/such/route'])).toMatch(
      /^\(no such route[^\n]*\)\nrouteOf\(\) calls:\n {2}\(none\)\nPaths written out:/,
    )
  })

  it('Given a route that does not exist, when it is opened, then the command fails with the way to list routes', () => {
    expect(() => run(['--open', '/no/such/route'])).toThrow(/no route/)
  })

  it('Given a word that matches nothing, when routes are searched, then the command fails', () => {
    expect(() => run(['no-such-word-anywhere'])).toThrow('No route matches.')
  })
})
