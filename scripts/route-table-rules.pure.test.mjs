import { describe, expect, it } from 'vitest'
import {
  compareRoutes,
  duplicateMiddlewareErrors,
  fileRoute,
  middlewareOf,
  exportsConstraints,
  exportsOnError,
  renderTable,
} from './route-table-rules.mjs'

describe('fileRoute', () => {
  it.each([
    ['_offline/evict.get.ts', 'GET', '/_offline/evict'],
    ['__mock/luma/ics/get.get.ts', 'GET', '/__mock/luma/ics/get'],
    ['_x/index.get.ts', 'GET', '/_x'],
    ['mutes/new.get.ts', 'GET', '/mutes/new'],
    ['mutes/index.post.ts', 'POST', '/mutes'],
    ['index.get.tsx', 'GET', '/'],
    [
      'account/export/account.json.get.ts',
      'GET',
      '/account/export/account.json',
    ],
    ['a.get.post.tsx', 'POST', '/a.get'],
    ['mutes/[handle]/release.post.ts', 'POST', '/mutes/:handle/release'],
    ['api/slides/[deck]/index.delete.ts', 'DELETE', '/api/slides/:deck'],
    ['a/[x]/b/[y].put.ts', 'PUT', '/a/:x/b/:y'],
  ])('Given %s, then it answers %s %s', (path, method, route) => {
    expect(fileRoute(path)).toEqual({ app: 'main', method, path: route })
  })

  it.each([
    'mutes/mutes.test.ts',
    'mutes/new.get.test.ts',
    'mutes/test-support.ts',
    'mutes/_shared.ts',
    '__mock/_x.get.ts',
  ])('Given %s, which is not a handler, then it is not a route', (path) => {
    expect(fileRoute(path)).toBeNull()
  })

  it.each([
    ['mutes/new.ts', /named <path>/],
    ['mutes/new.gett.ts', /named <path>/],
    ['mutes/New.get.ts', /not a path segment/],
    ['mutes/[...other].get.ts', /not a path segment/],
    ['mutes/[Handle]/x.get.ts', /not a path segment/],
    ['mutes/a_b.get.ts', /not a path segment/],
    ['.a.get.ts', /not a path segment/],
    ['a..b.get.ts', /not a path segment/],
    ['a..get.ts', /not a path segment/],
    ['[a.b].get.ts', /not a path segment/],
  ])('Given the misnamed %s, then it is an error', (path, message) => {
    const result = fileRoute(path)
    expect(result).toBeInstanceOf(Error)
    expect(result.message).toMatch(message)
  })
})

describe('compareRoutes', () => {
  const order = (routes) =>
    [...routes].sort(compareRoutes).map((r) => `${r.method} ${r.path}`)

  it('Given a static and a parameter segment at the same place, then the static one comes first', () => {
    expect(
      order([
        { method: 'GET', path: '/mutes/:handle' },
        { method: 'GET', path: '/mutes/new' },
      ]),
    ).toEqual(['GET /mutes/new', 'GET /mutes/:handle'])
  })

  it('Given parameters with different names before a static segment, then the name does not decide the order', () => {
    expect(
      order([
        { method: 'GET', path: '/a/:id/:x' },
        { method: 'GET', path: '/a/:user/new' },
      ]),
    ).toEqual(['GET /a/:user/new', 'GET /a/:id/:x'])
  })

  it('Given a path and a longer one, then the shorter comes first, and methods follow their usual order', () => {
    expect(
      order([
        { method: 'DELETE', path: '/a' },
        { method: 'GET', path: '/a/b' },
        { method: 'POST', path: '/a' },
        { method: 'GET', path: '/a' },
      ]),
    ).toEqual(['GET /a', 'POST /a', 'DELETE /a', 'GET /a/b'])
  })
})

describe('duplicateMiddlewareErrors', () => {
  it('Given both middleware extensions in one directory, when checked, then only that directory is reported', () => {
    expect(
      duplicateMiddlewareErrors([
        'auth/_middleware.ts',
        'other/_middleware.tsx',
        'auth/_middleware.tsx',
      ]),
    ).toEqual(['auth has two middleware files'])
  })
})

describe('middlewareOf', () => {
  it('Given middleware in a well-known directory, when classified, then it guards /.well-known', () => {
    expect(middlewareOf('well-known/_middleware.ts')).toEqual({
      app: 'main',
      path: '/.well-known/*',
    })
  })

  it('Given middleware in an invalid directory, when classified, then the error names the offending segment', () => {
    const result = middlewareOf('auth/[Handle]/_middleware.tsx')
    expect(result).toBeInstanceOf(Error)
    expect(result.message).toContain(
      'auth/[Handle]/_middleware.tsx: "[Handle]" is not a path segment',
    )
  })

  it.each([
    ['_middleware.ts', '/*'],
    ['__mock/luma/_middleware.ts', '/__mock/luma/*'],
    ['auth/_middleware.ts', '/auth/*'],
    ['a/[x]/b/[y]/_middleware.tsx', '/a/:x/b/:y/*'],
  ])(
    'Given %s, when classified, then it covers %s and is not a route',
    (file, path) => {
      expect(middlewareOf(file)).toEqual({ app: 'main', path })
      expect(fileRoute(file)).toBeNull()
    },
  )

  it.each([
    'auth/index.get.ts',
    '_shared.ts',
    '_middleware.test.ts',
    'auth/_middleware.js',
    '',
  ])('Given %s, when classified, then it is not middleware', (file) => {
    expect(middlewareOf(file)).toBeNull()
  })
})

describe('exportsConstraints', () => {
  it.each([
    'const constraints = {}\nexport { constraints }',
    'const x = {}; export { x as constraints }',
  ])(
    'Given %s, when local exports are read, then constraints are detected',
    (text) => {
      expect(exportsConstraints(text)).toBe(true)
    },
  )

  it.each([
    '/*\nexport const constraints = {}\n*/',
    '// export const constraints = {}',
    'export { default, /* constraints, */ other }',
    'export { constraints as other }',
  ])(
    'Given %s, when no active export is named constraints, then constraints are absent',
    (text) => {
      expect(exportsConstraints(text)).toBe(false)
    },
  )

  it('Given an exported constant, when the file is read, then constraints are detected', () => {
    expect(
      exportsConstraints("export const constraints = { id: '[1-9][0-9]*' }"),
    ).toBe(true)
  })

  it('Given a shared handler, when constraints are re-exported, then they are detected', () => {
    expect(
      exportsConstraints("export { default, constraints } from './[id].get'"),
    ).toBe(true)
  })

  it('Given local constraints, when only the default is re-exported, then constraints are absent', () => {
    expect(
      exportsConstraints(
        "const constraints = {}\nexport { default } from './[id].get'",
      ),
    ).toBe(false)
  })
})

describe('renderTable', () => {
  it('Given an exported error handler, when rendered, then its row uses the handler', () => {
    expect(exportsOnError('export const onError = handle')).toBe(true)
    expect(exportsOnError("export { h as onError } from './s'")).toBe(true)
    expect(exportsOnError('// export const onError = handle')).toBe(false)
    const table = renderTable([
      { method: 'GET', path: '/', module: './index', onError: true },
    ])
    expect(table).toContain("import { onError as error0 } from './index'")
    expect(table).toContain('onError: error0')
  })

  it('Given routes with and without constraints, when rendered, then only constrained rows use an import and keys stay plain', () => {
    const table = renderTable([
      {
        method: 'GET',
        path: '/reports/external/:id',
        module: '../routes/reports/external/[id].get',
        constraints: true,
      },
      {
        method: 'GET',
        path: '/about',
        module: '../routes/about.get',
        constraints: false,
      },
    ])
    expect(table).toContain(
      "import { constraints as c1 } from '../routes/reports/external/[id].get'",
    )
    expect(table).not.toContain('constraints as c0')
    expect(table).toContain("| 'GET /reports/external/:id'")
    expect(table).toContain(
      "{ app: 'main', method: 'GET', path: '/reports/external/:id', handler: r1, constraints: c1, early: false, onError: null },",
    )
    expect(table).toContain(
      "{ app: 'main', method: 'GET', path: '/about', handler: r0, constraints: null, early: false, onError: null },",
    )
  })

  it('Given no middleware, when the table is rendered, then it exports an empty list', () => {
    expect(renderTable([])).toContain(
      'export const fileMiddlewares = [] as const',
    )
  })

  it('Given nested middleware, when the table is rendered, then imports and handlers follow depth and name order', () => {
    const table = renderTable(
      [],
      [
        { path: '/auth/:id/*', module: '../routes/auth/[id]/_middleware' },
        { path: '/mutes/*', module: '../routes/mutes/_middleware' },
        { path: '/*', module: '../routes/_middleware' },
        { path: '/auth/*', module: '../routes/auth/_middleware' },
      ],
    )
    expect(table).toContain(`import m0 from '../routes/_middleware'
import m1 from '../routes/auth/_middleware'
import m2 from '../routes/mutes/_middleware'
import m3 from '../routes/auth/[id]/_middleware'`)
    expect(table).toContain(`export const fileMiddlewares = [
  { app: 'main', path: '/*', handler: m0 },
  { app: 'main', path: '/auth/*', handler: m1 },
  { app: 'main', path: '/mutes/*', handler: m2 },
  { app: 'main', path: '/auth/:id/*', handler: m3 },
] as const`)
  })

  it('Given routes in any order, then the table lists keys and imports in route order', () => {
    const table = renderTable([
      { method: 'POST', path: '/mutes/:handle/release', module: '../routes/a' },
      { method: 'GET', path: '/mutes/new', module: '../routes/b' },
    ])
    expect(table).toContain("import r0 from '../routes/b'")
    expect(table).toContain("import r1 from '../routes/a'")
    expect(table).toContain(
      "  | 'GET /mutes/new'\n  | 'POST /mutes/:handle/release'",
    )
    expect(table).toContain(
      "{ app: 'main', method: 'GET', path: '/mutes/new', handler: r0, constraints: null, early: false, onError: null },",
    )
  })

  it('Given no routes, then no key is valid', () => {
    expect(renderTable([])).toContain('export type RouteKey =\n  never')
  })

  it('Given two files for one route, then it is refused', () => {
    const route = { method: 'GET', path: '/a', module: '../routes/a' }
    expect(() =>
      renderTable([route, { ...route, module: '../routes/b' }]),
    ).toThrow(/GET \/a is defined twice/)
  })

  it('Given two routes that differ only in the name of a parameter, then they are refused, for they match the same requests', () => {
    expect(() =>
      renderTable([
        { method: 'GET', path: '/a/:id', module: '../routes/a/id' },
        { method: 'GET', path: '/a/:name', module: '../routes/a/name' },
      ]),
    ).toThrow(/GET \/a\/:name .* GET \/a\/:id/)
  })

  it('Given the same path with two methods, then both are kept', () => {
    expect(() =>
      renderTable([
        { method: 'GET', path: '/a/:id', module: '../routes/a/get' },
        { method: 'POST', path: '/a/:name', module: '../routes/a/post' },
      ]),
    ).not.toThrow()
  })
})

it('Given a terminal rest file, when building the table, then the wildcard follows the parent, static and parameter routes', () => {
  const wildcard = fileRoute('view/[...rest].get.ts')
  expect(wildcard).toEqual({ app: 'main', method: 'GET', path: '/view/*' })
  const table = renderTable(
    ['view/[...rest]', 'view/[id]', 'view/new', 'view/index'].map((module) => ({
      ...fileRoute(module + '.get.ts'),
      module,
    })),
  )
  expect(table.match(/GET \/view[^']*/g)).toEqual([
    'GET /view',
    'GET /view/new',
    'GET /view/:id',
    'GET /view/*',
  ])
})

it('Given a rest directory or an unsupported spelling, when parsing files, then the path is rejected', () => {
  expect(fileRoute('view/[...rest]/more.get.ts')).toBeInstanceOf(Error)
  expect(fileRoute('view/[...rest]/index.get.ts')).toBeInstanceOf(Error)
  expect(fileRoute('view/[...other].get.ts')).toBeInstanceOf(Error)
  expect(middlewareOf('view/[...rest]/_middleware.ts')).toBeInstanceOf(Error)
})

it('registers ALL after specific methods on the same path', () => {
  const routes = ['all', 'delete', 'get'].map((m) => fileRoute(`mcp.${m}.ts`))
  expect(routes.sort(compareRoutes)).toEqual([
    { app: 'main', method: 'GET', path: '/mcp' },
    { app: 'main', method: 'DELETE', path: '/mcp' },
    { app: 'main', method: 'ALL', path: '/mcp' },
  ])
})

it('maps only a leading well-known segment and rejects hidden files', () => {
  expect(fileRoute('well-known/oauth-protected-resource/mcp.get.ts')).toEqual({
    app: 'main',
    method: 'GET',
    path: '/.well-known/oauth-protected-resource/mcp',
  })
  expect(fileRoute('a/well-known.get.ts').path).toBe('/a/well-known')
  expect(fileRoute('.well-known/mcp.get.ts')).toBeInstanceOf(Error)
  expect(fileRoute('.well-known.get.ts')).toBeInstanceOf(Error)
})

describe('app directories', () => {
  const route = (module) => ({ ...fileRoute(module), module })

  it.each([
    ['@operator/index.get.ts', 'operator', '/'],
    ['@operator/metrics.get.ts', 'operator', '/metrics'],
    ['@content/[...rest].get.ts', 'content', '*'],
    [
      '@home/_home/shared/[build]/[lang]/[generation].get.ts',
      'home',
      '/_home/shared/:build/:lang/:generation',
    ],
  ])('Given %s, when parsed, then %s serves %s', (file, app, path) => {
    expect(fileRoute(file)).toEqual({ app, method: 'GET', path })
  })

  it('Given an unknown app, when parsed, then its files are rejected', () => {
    expect(fileRoute('@x/a.get.ts')).toBeInstanceOf(Error)
    expect(middlewareOf('@x/_middleware.ts')).toBeInstanceOf(Error)
  })

  it('Given root middleware in two apps, when checked, then they are not duplicates and the row names its app', () => {
    const module = '@operator/_middleware.ts'
    const middleware = middlewareOf(module)
    expect(middleware).toEqual({ app: 'operator', path: '/*' })
    expect(duplicateMiddlewareErrors(['_middleware.ts', module])).toEqual([])
    const table = renderTable(
      [{ ...route('a.get.ts'), early: true }],
      [{ ...middleware, module }],
    )
    expect(table).toContain("{ app: 'operator', path: '/*', handler: m0 }")
  })

  it('Given shared paths, when rendered, then only main contributes route keys', () => {
    const table = renderTable([
      route('@operator/a.get.ts'),
      route('a.get.ts'),
      route('@content/[...rest].get.ts'),
      route('@content/index.get.ts'),
    ])
    expect(table.match(/\| 'GET [^']+'/g)).toEqual(["| 'GET /a'"])
    expect(table).toContain("app: 'operator', method: 'GET', path: '/a'")
    expect(table).toContain("app: 'content', method: 'GET', path: '*'")
    expect(table.indexOf('@content/index')).toBeLessThan(
      table.indexOf('@content/[...rest]'),
    )
  })

  it('Given an early operator route, when rendered, then only operator middleware conflicts', () => {
    const early = { ...route('@operator/a.get.ts'), early: true }
    const main = { ...middlewareOf('_middleware.ts'), module: '_middleware' }
    expect(renderTable([early], [main])).toContain('early: e0')
    const operator = { ...main, app: 'operator' }
    expect(() => renderTable([early], [operator])).toThrow(/early.*skip/)
  })

  it('Given two main GET /a files, when rendered, then they conflict', () => {
    expect(() =>
      renderTable([route('a.get.ts'), route('a/index.get.ts')]),
    ).toThrow(/GET \/a is defined twice/)
  })
})
