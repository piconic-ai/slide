import { describe, expect, it } from 'vitest'
import { fileOf, splitRoutes } from './split-routes-plan.mjs'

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

describe('splitRoutes', () => {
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
    ['/api/slides', '/:deck', 'get', true, 'api/slides/[deck]/index.get.ts'],
  ])(
    'Given mount %s and path %s (%s), then the file is %s',
    (mount, sub, method, children, file) => {
      expect(fileOf(mount, sub, method, '.ts', children)).toBe(file)
    },
  )
})
