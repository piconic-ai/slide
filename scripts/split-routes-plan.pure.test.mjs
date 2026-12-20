import { describe, expect, it } from 'vitest'
import { exportedString, fileOf, splitRoutes } from './split-routes-plan.mjs'

const source = `
import { Hono, type Context } from 'hono'
import { z } from 'zod'
import { defineHandler } from '@/zero/server'
import { helper } from './helper'
import { unrelated } from './unrelated'

export const forms = new Hono<{ Bindings: Env }>()

function shared(c: Context) {
  return helper(c)
}

function once() {
  return z.string()
}

/** The list. */
forms.get(
  '/',
  defineHandler((c) => shared(c)),
)

forms.post(
  '/:id/go',
  defineHandler(async (c) => {
    once()
    return shared(c)
  }),
)

forms.get('/new', defineHandler(() => 'x'))
`

const split = (overrides = {}) =>
  splitRoutes({
    source,
    sourcePath: 'src/mutes/routes.ts',
    app: 'forms',
    mount: '/mutes',
    shared: 'src/mutes/shared-routes.ts',
    outDir: 'src/routes',
    ...overrides,
  })

const byPath = (result) =>
  Object.fromEntries(result.files.map((f) => [f.path, f.text]))

describe('splitRoutes with multiple apps', () => {
  const apps = [
    { name: 'api', mount: '/api/slides' },
    { name: 'forms', mount: '/my/slides' },
  ]
  const both = `
export const forms = new Hono()
export const api = new Hono()
const label = 'slide'
const title = 'new'
forms.get('/', () => label)
api.post('/save', () => label)
forms.get('/new', () => title)
api.get('/', h)
`

  it('Given interleaved routes, when split by app, then one shared file precedes the mounts in argument order', () => {
    const result = split({ apps, source: both })
    expect(result.problems).toEqual([])
    expect(result.files.map((f) => f.path)).toEqual([
      'src/mutes/shared-routes.ts',
      'src/routes/api/slides/save.post.ts',
      'src/routes/api/slides/index.get.ts',
      'src/routes/my/slides/index.get.ts',
      'src/routes/my/slides/new.get.ts',
    ])
    expect(result.files[0].text).toContain("export const label = 'slide'")
    expect(result.files[0].text).toContain("export const title = 'new'")
  })

  const guards = (body) => ({
    apps: apps.map(({ name }) => ({ name, mount: '/slides' })),
    source: `
export const forms = new Hono()
export const api = new Hono()
forms.use('*', (c, next) => { return next() })
api.use('*', (c,next)=>{${body}})
forms.get('/', h)
api.post('/', h)
`,
  })

  it('Given identical middleware except for whitespace, when mounts coincide, then one middleware is emitted', () => {
    const result = split(guards('return next()'))
    expect(result.problems).toEqual([])
    expect(
      result.files.filter((f) => f.path.endsWith('/_middleware.ts')),
    ).toHaveLength(1)
  })

  it('Given separate mounts, when each app uses middleware, then each guard precedes its own routes', () => {
    const result = split({ ...guards('return c.text("blocked")'), apps })
    expect(result.problems).toEqual([])
    expect(result.files.map((f) => f.path)).toEqual([
      'src/routes/api/slides/_middleware.ts',
      'src/routes/api/slides.post.ts',
      'src/routes/my/slides/_middleware.ts',
      'src/routes/my/slides.get.ts',
    ])
    expect(result.files[0].text).toContain('return c.text("blocked")')
    expect(result.files[2].text).toContain('return next()')
  })

  it('Given different middleware, when mounts coincide, then both apps and the mount are reported without files', () => {
    const result = split(guards('return c.text("blocked")'))
    expect(result.files).toEqual([])
    for (const name of ['/slides', 'forms', 'api'])
      expect(result.problems.join('\n')).toContain(name)
  })

  const sameMount = (code) =>
    split({
      apps: apps.map(({ name }) => ({ name, mount: '/slides' })),
      source: `
const forms = new Hono()
const api = new Hono()
${code}
`,
    })

  it.each(['api = new Hono().use(auth)', 'helper = makeHelper()'])(
    'Given an app declared alongside %s, when split, then the declaration is refused',
    (other) => {
      const result = split({
        apps,
        source: `const forms = new Hono(), ${other}\nforms.get('/', h)`,
      })
      expect(result.files).toEqual([])
      expect(result.problems.join('\n')).toMatch(/forms.*declarator/)
    },
  )

  it('Given middleware differing only in comments, when split, then one middleware is written', () => {
    const result = sameMount(`
forms.use('*', guard(/* reason */ 'a b'))
api.use('*', guard('a b'))
forms.get('/', h)
api.post('/', h)
`)
    expect(result.problems).toEqual([])
    expect(
      result.files.filter((f) => f.path.endsWith('/_middleware.ts')),
    ).toHaveLength(1)
  })

  it.each([
    ["guard('a b')", "guard('ab')"],
    ['first', ''],
    ['', 'first'],
    ['first;second', 'second;first'],
    ['first;first', 'first'],
  ])(
    'Given middleware lists "%s" and "%s", when sharing a mount, then a mismatch stops both apps',
    (a, b) => {
      const uses = (name, list) =>
        list
          .split(';')
          .filter(Boolean)
          .map((handler) => `${name}.use('*', ${handler})`)
          .join('\n')
      const result = sameMount(`
${uses('forms', a)}
${uses('api', b)}
forms.get('/', h)
api.post('/', h)
`)
      expect(result.files).toEqual([])
      for (const name of ['/slides', 'forms', 'api'])
        expect(result.problems.join('\n')).toContain(name)
    },
  )

  it.each(['', "forms.get('/new', h)"])(
    'Given two GET roots with child route "%s", when sharing a mount, then the overlapping route stops the split',
    (child) => {
      const result = sameMount(`forms.get('/', h)\napi.get('/', h)\n${child}`)
      expect(result.files).toEqual([])
      expect(result.problems.join('\n')).toMatch(/slides.*get/)
    },
  )

  it('Given a file and an index file for the same GET path, when split, then neither is written', () => {
    const result = sameMount("forms.get('/item', h)\napi.get('/item/index', h)")
    expect(result.files).toEqual([])
    expect(result.problems.join('\n')).toMatch(/item.*get/)
  })

  it('Given a legacy app and mount, when split, then the result matches a single apps entry', () => {
    expect(split()).toEqual(
      split({ apps: [{ name: 'forms', mount: '/mutes' }] }),
    )
  })

  it('Given an unlisted app, when splitting its routes, then no files are emitted', () => {
    const result = split({ apps, source: both + "\nother.get('/', h)" })
    expect(result.files).toEqual([])
    expect(result.problems.join('\n')).toMatch(/not a route/)
  })

  it('Given two declared apps, when only one is selected, then the other app stops the split', () => {
    const result = split({ apps: apps.slice(0, 1), source: both })
    expect(result.files).toEqual([])
    expect(result.problems.join('\n')).toMatch(/not a route.*forms\.get/)
  })
})

describe('splitRoutes', () => {
  it.each(['let', 'var'])(
    'Given shared %s state, when a handler increments it, then the split stops before moving it',
    (keyword) => {
      const result = split({
        source: `
const forms = new Hono()
${keyword} count = 0
forms.get('/count', () => count)
forms.post('/increment', () => ++count)
`,
      })
      expect(result.files).toEqual([])
      expect(result.problems).toContain(
        'count is mutable module state: not moved',
      )
    },
  )

  it.each([
    ['/slides', '/index'],
    ['/slides/index', '/'],
  ])(
    'Given mount %s and route %s, when the final segment is index, then the split stops even without a collision',
    (mount, path) => {
      const result = split({
        mount,
        source: `const forms = new Hono()\nforms.get('${path}', h)`,
      })
      expect(result.files).toEqual([])
      expect(result.problems.join('\n')).toContain('/slides/index')
    },
  )

  it('Given a route under /well-known, when split, then the split stops because the directory means /.well-known', () => {
    const result = split({
      mount: '/',
      source: `const forms = new Hono()\nforms.get('/well-known/x', h)`,
    })
    expect(result.files).toEqual([])
    expect(result.problems.join('\n')).toContain('/well-known/x')
  })

  it('Given a parameter repeated across mount and subpath, when split, then the duplicate is reported', () => {
    const result = split({
      mount: '/org/:id',
      source: "const forms = new Hono()\nforms.get('/:id', h)",
    })
    expect(result.problems.join('\n')).toContain('parameter :id appears twice')
    expect(result.files).toEqual([])
  })

  it.each([
    ['/org', '/:id?'],
    ['/org/:id?', '/show'],
  ])(
    'Given an optional parameter in %s and %s, when split, then no files are written',
    (mount, path) => {
      const result = split({
        mount,
        source: `const forms = new Hono()\nforms.get('${path}', h)`,
      })
      expect(result.problems.join('\n')).toMatch(/optional parameter :id/)
      expect(result.files).toEqual([])
    },
  )
  it('Given a parameter pattern in the mount, when split, then no files are written and the mount is named', () => {
    const result = split({ mount: '/org/:org{[0-9]+}' })
    expect(result.files).toEqual([])
    expect(result.problems.join('\n')).toMatch(/mount has a parameter pattern/)
  })

  it.each(['/:id{[^/]+}', '/:id{a{2}/b}', '/:id{[}][^/]+}'])(
    'Given a slash inside the pattern in %s, when split, then the pattern is refused',
    (path) => {
      const result = split({ source: source + `\nforms.get('${path}', h)` })
      expect(result.files).toEqual([])
      expect(result.problems.join('\n')).toMatch(/parameter pattern.*slash/)
    },
  )

  it('Given a slash after a nested quantifier and its enclosing pattern, when split, then it separates directories', () => {
    const result = split({
      source: source + "\nforms.get('/:id{a{2}}/next', h)",
    })
    expect(result.problems).toEqual([])
    expect(byPath(result)['src/routes/mutes/[id]/next.get.ts']).toContain(
      "export const constraints = { id: 'a{2}' }",
    )
  })

  const reports = (code) =>
    split({
      mount: '/reports',
      source: `import { Hono } from 'hono'
import { defineHandler } from '@/zero/server'
export const forms = new Hono()
${code}`,
    })

  it('Given a destructured factory used by two routes, when split, then both import the shared handler', () => {
    const result = split({
      source: `
import { Hono } from 'hono'
import { createFactory } from 'hono/factory'
export const forms = new Hono()
const { defineHandler } = createFactory<ArticleEnv>()
forms.get('/x', defineHandler(h))
forms.post('/y', defineHandler(h))
`,
    })
    expect(result.problems).toEqual([])
    const files = byPath(result)
    expect(files['src/mutes/shared-routes.ts']).toContain(
      'export const { defineHandler } = createFactory<ArticleEnv>()',
    )
    for (const route of ['x.get', 'y.post'])
      expect(files[`src/routes/mutes/${route}.ts`]).toContain(
        "import { defineHandler } from '../../mutes/shared-routes'",
      )
  })

  it('Given exported destructuring, when split, then only the bound names move with their dependency', () => {
    const result = reports(`
const { source: values } = makeValues()
export const { x } = values
export const { a, b: c, nested: [first, , { last }], ...rest } = values
export const [left, right] = values
forms.get('/', h)
`)
    expect(result.problems).toEqual([])
    expect(result.moved.names).toEqual([
      'x',
      'a',
      'c',
      'first',
      'last',
      'rest',
      'left',
      'right',
    ])
    const shared = byPath(result)['src/mutes/shared-routes.ts']
    expect(shared).toContain('const { source: values } = makeValues()')
    expect(shared).toContain('export const { x } = values')
    expect(shared).not.toContain('export export')
  })

  it('Given unused destructuring, when split, then the local name is reported', () => {
    const result = reports("const { key: local } = values\nforms.get('/', h)")
    expect(result.problems).toEqual(['local is not used'])
  })

  it.each([
    '/:id{[0-9]+}/:id{[a-z]+}',
    '/:id/:id',
    '/:id{[0-9]+}/:id',
    '/:id/:id{[a-z]+}',
  ])(
    'Given a repeated parameter in %s, when split, then the parameter is named and no files are written',
    (path) => {
      const result = reports(`forms.get('${path}', h)`)
      expect(result.problems.join('\n')).toContain(
        'parameter :id appears twice',
      )
      expect(result.files).toEqual([])
    },
  )

  it('Given string constants used only in paths, when split, then concatenations and templates become file names without declarations', () => {
    const result = reports(`
const base = \`/authorship\`
const path = base + '/:deck'
forms.get(path, h)
forms.post(path + '/code', h)
forms.post(\`\${path}/x\`, h)`)
    expect(result.problems).toEqual([])
    expect(Object.keys(byPath(result)).toSorted()).toEqual([
      'src/routes/reports/authorship/[deck]/code.post.ts',
      'src/routes/reports/authorship/[deck]/index.get.ts',
      'src/routes/reports/authorship/[deck]/x.post.ts',
    ])
    expect(JSON.stringify(result.files)).not.toMatch(/const (base|path)/)
  })

  it('Given a path used by two handlers, when split, then its declaration stays shared', () => {
    const result = reports(`
const path = '/authorship/:deck'
forms.get(path, () => path)
forms.post(path, () => path)`)
    expect(result.problems).toEqual([])
    expect(byPath(result)['src/mutes/shared-routes.ts']).toContain(
      "export const path = '/authorship/:deck'",
    )
  })

  it('Given a constrained parameter, when split, then only the handler file contents carry the pattern', () => {
    const result = reports("forms.get('/external/:id{[1-9][0-9]*}', h)")
    expect(result.problems).toEqual([])
    expect(byPath(result)['src/routes/reports/external/[id].get.ts']).toContain(
      "export const constraints = { id: '[1-9][0-9]*' }",
    )
  })

  it.each([
    ['/external/:id', 'default'],
    ['/external/:id{[1-9][0-9]*}', 'default, constraints'],
  ])(
    'Given multiple methods on %s, when split, then later methods only re-export the first handler',
    (path, names) => {
      const result = reports(`
const path = '${path}'
forms.on(['GET', 'POST'], path, defineHandler(() => 'ok'))`)
      expect(result.problems).toEqual([])
      const files = byPath(result)
      expect(files['src/routes/reports/external/[id].get.ts']).toContain(
        "export default defineHandler(() => 'ok')",
      )
      expect(files['src/routes/reports/external/[id].post.ts']).toBe(
        `export { ${names} } from './[id].get'\n`,
      )
    },
  )

  it.each([
    'const path = getPath()',
    "let path = '/x'",
    'const path = `/${id}`',
  ])(
    'Given %s, when the path cannot be resolved statically, then splitting stops',
    (declaration) => {
      const result = reports(`${declaration}\nforms.get(path, h)`)
      expect(result.files).toEqual([])
      expect(result.problems.length).toBeGreaterThan(0)
    },
  )

  it('Given a constant used in a path and one handler, when split, then the handler imports it from the shared file', () => {
    const result = reports(`
const path = '/x'
forms.get(path, () => path)`)
    expect(result.problems).toEqual([])
    const files = byPath(result)
    expect(files['src/mutes/shared-routes.ts']).toContain(
      "export const path = '/x'",
    )
    expect(files['src/routes/reports/x.get.ts']).toContain('import { path }')
  })

  it('Given a POST-first registration with a child route, when split, then GET re-exports the index POST file', () => {
    const result = reports(`
forms.on(['POST', 'GET'], '/:id{[1-9][0-9]*}', h)
forms.post('/:id/code', h)`)
    expect(result.problems).toEqual([])
    const files = byPath(result)
    expect(files['src/routes/reports/[id]/index.post.ts']).toContain(
      'export default h',
    )
    expect(files['src/routes/reports/[id]/index.get.ts']).toBe(
      "export { default, constraints } from './index.post'\n",
    )
  })

  const withMiddleware = (code) =>
    source.replace('/** The list. */', code + '\n/** The list. */')

  it('Given one wildcard middleware, when split, then it keeps its own declarations and imports shared ones', () => {
    const result = split({
      source: withMiddleware(`
function guard(c: Context) { return shared(c) }
forms.use('*', guard)`),
    })
    expect(result.problems).toEqual([])
    const text = byPath(result)['src/routes/mutes/_middleware.ts']
    expect(text).toContain('function guard(c: Context)')
    expect(text).toContain("import { shared } from '../../mutes/shared-routes'")
    expect(text).toContain('export default guard')
  })

  it('Given an inline middleware, when split, then Hono still supplies its parameter types', () => {
    const result = split({
      source: withMiddleware(
        "forms.use('*', async (c, next) => { await next() })",
      ),
    })
    expect(result.problems).toEqual([])
    expect(byPath(result)['src/routes/mutes/_middleware.ts']).toContain(
      "export default (async (c, next) => { await next() }) satisfies import('hono').MiddlewareHandler<{ Bindings: Env }>",
    )
  })

  it('Given multiple middleware calls, when split, then the default array preserves registration order', () => {
    const result = split({
      source: withMiddleware(`
const first = () => 1
const second = () => 2
forms.use(first)
forms.use('*', second)`),
    })
    expect(result.problems).toEqual([])
    const text = byPath(result)['src/routes/mutes/_middleware.ts']
    expect(text).toContain('const first')
    expect(text).toContain('const second')
    expect(text).toContain('export default [first, second]')
  })

  it('Given middleware with an empty mount, when split, then it stops to avoid affecting every request', () => {
    const result = split({
      source: withMiddleware('forms.use(logger)'),
      mount: '',
    })
    expect(result.files).toEqual([])
    expect(result.problems.join('\n')).toMatch(/every request/)
  })

  it('Given middleware with JSX, when split from a TSX file, then it keeps the TSX extension', () => {
    const result = split({
      sourcePath: 'src/mutes/routes.tsx',
      source: withMiddleware('forms.use((c) => c.html(<div>Denied</div>))'),
    })
    expect(result.problems).toEqual([])
    expect(byPath(result)['src/routes/mutes/_middleware.tsx']).toContain(
      '<div>Denied</div>',
    )
  })

  it('Given middleware mounted at /, when split, then it stops to avoid affecting every request', () => {
    const result = split({
      source: withMiddleware('forms.use(logger)'),
      mount: '/',
    })
    expect(result.files).toEqual([])
    expect(result.problems.join('\n')).toMatch(/every request/)
  })

  it('Given middleware scoped to a path, when split, then it refuses to broaden the scope', () => {
    const result = split({
      source: withMiddleware("forms.use('/new', logger)"),
    })
    expect(result.files).toEqual([])
    expect(result.problems.join('\n')).toMatch(/only accepts the path/)
  })

  it('Given public declarations and an exported app, when split, then only the public helpers move with their dependencies', () => {
    const result = split({
      sourcePath: 'src/mutes/routes.ts',
      source: `
        import { Hono } from 'hono'
        export const forms = new Hono()
        const prefix = 'hello'
        export const greeting = prefix + '!'
        export type Message = string
        export function message(): Message { return greeting }
        forms.get('/', c => c.text(greeting))
      `,
    })
    expect(result.problems).toEqual([])
    expect(result.moved).toEqual({
      from: 'src/mutes/routes.ts',
      to: 'src/mutes/shared-routes.ts',
      names: ['greeting', 'Message', 'message'],
    })
    const shared = byPath(result)['src/mutes/shared-routes.ts']
    expect(shared).toContain("const prefix = 'hello'")
    expect(shared).toContain('export const greeting')
    expect(shared).toContain('export type Message')
    expect(shared).toContain('export function message')
    expect(shared).not.toContain('export export')
    expect(shared).not.toContain('forms')
  })

  it('Given an app exported under an alias, when split, then the export is ignored', () => {
    const result = split({
      source: source + '\nexport { forms as formRoutes }',
    })
    expect(result).toEqual(split())
  })

  it('Given three routes, when split, then each gets a file named after its route', () => {
    expect(Object.keys(byPath(split())).toSorted()).toEqual([
      'src/mutes/shared-routes.ts',
      'src/routes/mutes/[id]/go.post.ts',
      'src/routes/mutes/index.get.ts',
      'src/routes/mutes/new.get.ts',
    ])
  })

  it('Given a declaration that two routes use, when split, then it is exported from the shared file and imported by both', () => {
    const files = byPath(split())
    expect(files['src/mutes/shared-routes.ts']).toContain(
      'export function shared(c: Context)',
    )
    expect(files['src/mutes/shared-routes.ts']).toContain(
      "import type { Context } from 'hono'",
    )
    expect(files['src/mutes/shared-routes.ts']).toContain(
      "import { helper } from './helper'",
    )
    expect(files['src/routes/mutes/index.get.ts']).toContain(
      "import { shared } from '../../mutes/shared-routes'",
    )
    expect(files['src/routes/mutes/[id]/go.post.ts']).toContain(
      "import { shared } from '../../../mutes/shared-routes'",
    )
  })

  it('Given a declaration that one route uses, when split, then it moves into that route and nowhere else', () => {
    const files = byPath(split())
    expect(files['src/routes/mutes/[id]/go.post.ts']).toContain(
      'function once()',
    )
    expect(files['src/mutes/shared-routes.ts']).not.toContain('once')
    expect(files['src/routes/mutes/index.get.ts']).not.toContain('once')
  })

  it('Given imports, when split, then each file keeps only what it uses, from a path that still points at the same module', () => {
    const files = byPath(split())
    expect(files['src/routes/mutes/new.get.ts']).toBe(
      [
        "import { defineHandler } from '@/zero/server'",
        '',
        "export default defineHandler(() => 'x')",
        '',
      ].join('\n'),
    )
    expect(files['src/routes/mutes/[id]/go.post.ts']).toContain(
      "import { z } from 'zod'",
    )
    expect(JSON.stringify(files)).not.toContain('unrelated')
  })

  it('Given a comment above a route, when split, then it stays above the handler', () => {
    expect(byPath(split())['src/routes/mutes/index.get.ts']).toContain(
      '/** The list. */\nexport default defineHandler',
    )
  })

  it('Given something that is not a route, when split, then nothing is written and the line is named', () => {
    const result = split({ source: source + "\nforms.use('*', logger)\n" })
    expect(result.files).toEqual([])
    expect(result.problems.join('\n')).toMatch(/not a route/)
  })

  it('Given an app that is created with middleware, when split, then it is refused, for the middleware would be lost', () => {
    const result = split({
      source: source.replace(
        'new Hono<{ Bindings: Env }>()',
        "new Hono<{ Bindings: Env }>().use('*', auth)",
      ),
    })
    expect(result.files).toEqual([])
    expect(result.problems.join('\n')).toMatch(
      /forms is not created by `new Hono/,
    )
  })

  it('Given two routes that would be the same file, when split, then nothing is written and both are named', () => {
    const result = split({
      source:
        "import { Hono } from 'hono'\nconst forms = new Hono()\nforms.get('/', h)\nforms.get('/index', h)\n",
    })
    expect(result.files).toEqual([])
    expect(result.problems.join('\n')).toMatch(
      /same file.*mutes\/index\.get\.ts/,
    )
  })

  it('Given one statement that declares two names used by two routes, when split, then the shared file declares it once', () => {
    const result = split({
      source:
        "import { Hono } from 'hono'\nexport const forms = new Hono()\nconst a = 1, b = 2\nforms.get('/x', (c) => a)\nforms.get('/y', (c) => b)\n",
    })
    const text = byPath(result)['src/mutes/shared-routes.ts']
    expect(text.match(/export const a = 1, b = 2/g)).toHaveLength(1)
  })

  it('Given an import that is there for its effect, when split, then it is refused, for no route could keep it', () => {
    const result = split({ source: "import './initialize'\n" + source })
    expect(result.files).toEqual([])
    expect(result.problems.join('\n')).toMatch(
      /\.\/initialize is imported for its effect/,
    )
  })

  it('Given a path that is not a string, when split, then it is refused', () => {
    const result = split({ source: source + '\nforms.get(PATH, h)\n' })
    expect(result.files).toEqual([])
  })
})

describe('fileOf', () => {
  it.each([
    ['/mutes', '/', 'post', true, 'mutes/index.post.ts'],
    ['/mutes', '/new', 'get', false, 'mutes/new.get.ts'],
    [
      '/mutes',
      '/:handle/release',
      'post',
      false,
      'mutes/[handle]/release.post.ts',
    ],
    ['/', '/', 'get', false, 'index.get.ts'],
    ['/', '/_x', 'get', false, '_x/index.get.ts'],
    ['/', '/_offline/evict', 'get', false, '_offline/evict.get.ts'],
    ['/__mock/luma', '/ics/get', 'get', false, '__mock/luma/ics/get.get.ts'],
    [
      '/',
      '/account/export/account.json',
      'get',
      false,
      'account/export/account.json.get.ts',
    ],
    ['/api/slides', '/:deck', 'get', true, 'api/slides/[deck]/index.get.ts'],
  ])(
    'Given mount %s and path %s (%s), then the file is %s',
    (mount, sub, method, children, file) => {
      expect(fileOf(mount, sub, method, '.ts', children)).toBe(file)
    },
  )
})

describe('imported paths and scoped middleware', () => {
  const resolveImported = (specifier, name) =>
    specifier === './paths' && name === 'BASE' ? '/communities' : undefined
  const scoped = (code) =>
    split({
      mount: '/',
      resolveImported,
      source: `import { BASE as base } from './paths'
const forms = new Hono()
${code}`,
    })

  it('Given an imported path alias, when concatenated with a constrained parameter, then the route keeps its constraint', () => {
    const result = scoped("forms.get(base + '/:id{[1-9][0-9]*}', h)")
    expect(result.problems).toEqual([])
    expect(byPath(result)['src/routes/communities/[id].get.ts']).toContain(
      "id: '[1-9][0-9]*'",
    )
  })

  it('Given an unresolved import, when used as a route path, then the split stops', () => {
    const result = split({
      resolveImported,
      source: "import { UNKNOWN } from './paths'\nforms.get(UNKNOWN, h)",
    })
    expect(result.files).toEqual([])
    expect(result.problems.join()).toMatch(/string path/)
  })

  it('Given an exact leaf path, when a sibling has a similar prefix, then only the leaf gets middleware', () => {
    const result = scoped(`
const leaf = base + '/new'
forms.use(leaf, guard)
forms.get(leaf, h)
forms.get('/communities/news/item', h)`)
    expect(result.problems).toEqual([])
    expect(
      byPath(result)['src/routes/communities/new/_middleware.ts'],
    ).toContain('export default guard')
  })

  it('Given nested middleware after a sibling route, when split, then both directories keep their guards', () => {
    const result = scoped(`
forms.use(base + '/*', first)
forms.get('/news/new', h)
const row = base + '/:id'
forms.use(\`\${row}/*\`, second)
forms.post(row + '/edit', h)`)
    expect(result.problems).toEqual([])
    expect(byPath(result)['src/routes/communities/_middleware.ts']).toContain(
      'export default first',
    )
    expect(
      byPath(result)['src/routes/communities/[id]/_middleware.ts'],
    ).toContain('export default second')
  })

  it.each([
    ["forms.use(base, guard)\nforms.get(base + '/item', h)", /child routes/],
    ["forms.use('/:id{[0-9]+}/*', guard)", /pattern/],
    ['forms.use(makePath(), guard)', /static path/],
    ["forms.get(base, h)\nforms.use(base + '/*', guard)", /earlier routes/],
  ])(
    'Given unsafe middleware %s, when split, then no files are emitted',
    (code, reason) => {
      const result = scoped(code)
      expect(result.files).toEqual([])
      expect(result.problems.join()).toMatch(reason)
    },
  )

  it.each(['', 'other', 'guard'])(
    'Given another app with guard "%s", when directories coincide across mounts, then only matching guards are shared',
    (guard) => {
      const result = split({
        apps: [
          { name: 'forms', mount: '/' },
          { name: 'api', mount: '/communities' },
        ],
        source: `
const forms = new Hono()
const api = new Hono()
forms.use('/communities/*', guard)
${guard ? 'api.use(' + guard + ')' : ''}
forms.get('/communities', h)
api.post('/item', h)`,
      })
      if (guard === 'guard') {
        expect(result.problems).toEqual([])
        expect(
          result.files.filter((f) => f.path.endsWith('_middleware.ts')),
        ).toHaveLength(1)
      } else {
        expect(result.files).toEqual([])
        expect(result.problems.join()).toMatch(/different middleware/)
      }
    },
  )
})

it('Given two path constants for one directory, when split, then both guards remain in order without unused constants', () => {
  const result = split({
    source: `
const forms = new Hono()
const one = '/new'
const two = '/new/*'
forms.use(one, first)
forms.use(two, second)
forms.get('/new', h)`,
  })
  expect(result.problems).toEqual([])
  expect(byPath(result)['src/routes/mutes/new/_middleware.ts']).toContain(
    'export default [first, second]',
  )
})

it('Given local and exported declarations, when resolving a path, then only static exported constants are returned', () => {
  const read = (name) =>
    exportedString(
      'paths.ts',
      `
const root = '/communities'
export const PATH = \`\${root}/\` + 'new'
export const DYNAMIC = makePath()
export let mutable = '/bad'`,
      name,
    )
  expect(read('PATH')).toBe('/communities/new')
  for (const name of ['root', 'DYNAMIC', 'mutable', 'missing'])
    expect(read(name)).toBeUndefined()
})

it('Given a terminal wildcard, when split, then the rest file is beside the index', () => {
  const result = split({
    mount: '/',
    source:
      "const forms = new Hono()\nforms.get('/view', h)\nforms.get('/view/*', h)",
  })
  expect(result.problems).toEqual([])
  expect(result.files.map((file) => file.path)).toEqual([
    'src/routes/view/index.get.ts',
    'src/routes/view/[...rest].get.ts',
  ])
})

it('Given a wildcard in the middle, when split, then no files are emitted', () => {
  const result = split({
    source: "const forms = new Hono()\nforms.get('/view/*/more', h)",
  })
  expect(result.files).toEqual([])
  expect(result.problems.join()).toMatch(/wildcard/)
})

it.each([
  ['/communities/new', '/communities/:id/*'],
  [
    '/communities/:id/external-talks/new',
    '/communities/:id/external-talks/:talk/*',
  ],
  [
    '/communities/:id/external-talks/new/preview',
    '/communities/:id/external-talks/:talk/*',
  ],
  ['/communities/:id', '/communities/new'],
  ['/communities/*', '/communities/new/edit'],
])(
  'Given GET %s before use(%s), when the paths overlap, then the split reports the earlier route',
  (path, guard) => {
    const result = split({
      mount: '/',
      source: `const forms = new Hono()
forms.get('${path}', h)
forms.use('${guard}', guard)`,
    })
    expect(result.files).toEqual([])
    expect(result.problems.join()).toContain(
      `use(${guard}) comes after GET ${path}`,
    )
  },
)

it('Given a guard matching only later routes, when split, then the middleware keeps its directory', () => {
  const result = split({
    mount: '/',
    source: `const forms = new Hono()
forms.get('/communities/new', h)
forms.use('/communities/:id/edit/*', guard)
forms.post('/communities/:id/edit', h)`,
  })
  expect(result.problems).toEqual([])
  expect(
    byPath(result)['src/routes/communities/[id]/edit/_middleware.ts'],
  ).toContain('export default guard')
})

it('writes only a leading .well-known segment without the dot', () => {
  expect(fileOf('/', '/.well-known/mcp', 'get', '.ts', false)).toBe(
    'well-known/mcp.get.ts',
  )
  expect(fileOf('/a', '/well-known', 'get', '.ts', false)).toBe(
    'a/well-known.get.ts',
  )
  expect(fileOf('/a', '/.well-known', 'get', '.ts', false)).toBe(
    'a/.well-known.get.ts',
  )
})

function planRoutes(source, resolveImported) {
  return splitRoutes({
    source: `const app = new Hono(); ${source}`,
    sourcePath: 'src/example.ts',
    mount: '/',
    app: 'app',
    shared: 'src/shared.ts',
    outDir: 'src/routes',
    resolveImported,
  })
}

it('splits app.all into a single all-method handler', () => {
  const plan = planRoutes("app.all('/mcp', handler)")
  expect(plan.problems).toEqual([])
  expect(plan.files).toEqual([
    {
      path: 'src/routes/mcp.all.ts',
      text: expect.stringContaining('export default handler'),
    },
  ])
})

it('expands imported languages and preserves the parameter constraint', () => {
  const plan = planRoutes(
    "import { languages } from './languages'; " +
      'for (const language of languages) { app.get(`/covers/${language}/:rest{.+}`, handler) }',
    (_, name) =>
      exportedString(
        'src/languages.ts',
        "export const languages = ['ja', 'en'] as const",
        name,
      ),
  )
  expect(plan.problems).toEqual([])
  expect(plan.files.map((file) => file.path)).toEqual([
    'src/routes/covers/ja/[rest].get.ts',
    'src/routes/covers/en/[rest].get.ts',
  ])
  for (const file of plan.files) expect(file.text).toContain("rest: '.+'")
})

it.each(['[A_PATH, B_PATH]', 'paths'])('expands paths from %s', (array) => {
  const plan = planRoutes(
    `const A_PATH = '/a', B_PATH = '/b'
     ${array === 'paths' ? 'const paths = [A_PATH, B_PATH]' : ''}
     for (const path of ${array}) app.get(path, handler)`,
  )
  expect(plan.problems).toEqual([])
  expect(plan.files.map((file) => file.path)).toEqual([
    'src/routes/a.get.ts',
    'src/routes/b.get.ts',
  ])
})

it.each([
  ["for (const x of ['/a']) app.get(x, () => x)", 'handler references'],
  ["for (const x of ['/a']) app.get('/a', handler)", 'path does not use'],
  ['for (const x of unknown) app.get(x, handler)', 'constant string array'],
  ["for (const x of ['/a', 2]) app.get(x, handler)", 'constant string array'],
  ["for (const x of ['/a']) { app.get(x, h); app.post(x, h) }", 'one route'],
])('rejects unsafe expansion of %s', (source, reason) => {
  const plan = planRoutes(source)
  expect(plan.files).toEqual([])
  expect(plan.problems.join(' ')).toContain(reason)
})

it('Given two apps, when split, then only routes of the guarded app export its error handler', () => {
  const result = split({
    apps: [
      { name: 'api', mount: '/api' },
      { name: 'forms', mount: '/forms' },
    ],
    source: `
const api = new Hono()
const forms = new Hono()
api.use('*', guard)
api.get('/read', read)
api.post('/write', write)
forms.get('/read', read)
const handle = (error, c) => c.text(error.message)
api.onError(handle)
`,
  })
  expect(result.problems).toEqual([])
  const files = byPath(result)
  expect(files['src/mutes/shared-routes.ts']).toContain('export const handle')
  for (const name of ['read.get', 'write.post'])
    expect(files[`src/routes/api/${name}.ts`]).toContain(
      "export { handle as onError } from '../../mutes/shared-routes'",
    )
  expect(files['src/routes/api/_middleware.ts']).not.toContain('onError')
  expect(files['src/routes/forms/read.get.ts']).not.toContain('onError')
})

it('Given a single route, when split, then its imported error handler is shared', () => {
  const result = split({
    source: `
import { handle } from './errors'
const forms = new Hono()
forms.get('/read', read)
forms.onError(handle)
`,
  })
  expect(result.problems).toEqual([])
  expect(byPath(result)['src/mutes/shared-routes.ts']).toContain(
    'export { handle }',
  )
})
