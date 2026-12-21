import { describe, expect, it } from 'vitest'
import {
  enclosing,
  exactly,
  findUses,
  matching,
  parseRoute,
  rowText,
  summary,
  usePatterns,
  usesText,
} from './routes-query.mjs'

const route = (method, path, file, app = 'main') => ({
  app,
  method,
  path,
  file: `src/routes/${file}`,
})
const ROUTES = [
  route('POST', '/mutes', 'mutes/index.post.ts'),
  route('POST', '/mutes/:handle/release', 'mutes/[handle]/release.post.ts'),
  route('GET', '/mutes/new', 'mutes/new.get.ts'),
  route('GET', '/', '@operator/index.get.ts', 'operator'),
  route('GET', '/robots.txt', 'robots.txt.get.ts'),
]

describe('parseRoute', () => {
  it.each([
    ['POST /mutes/:handle/release', 'POST', '/mutes/:handle/release'],
    ['post   /mutes', 'POST', '/mutes'],
    ['/mutes/new', null, '/mutes/new'],
    ['GET *', 'GET', '*'],
  ])(
    'Given %j, when it is parsed, then the method is %j and the path %j',
    (text, method, path) => {
      expect(parseRoute(text)).toEqual({ method, path })
    },
  )

  it('Given text that is not a route, when it is parsed, then it says how to write one', () => {
    expect(() => parseRoute('mutes')).toThrow(/not a route: 'mutes'/)
  })
})

describe('finding a route', () => {
  it('Given words in another case, when routes are matched, then every word must appear in the method, path or file', () => {
    expect(matching(ROUTES, ['MUTES', 'post']).map((r) => r.path)).toEqual([
      '/mutes',
      '/mutes/:handle/release',
    ])
    expect(matching(ROUTES, ['mutes', 'nowhere'])).toEqual([])
  })

  it('Given a path with and without a method, when routes are looked up, then the method narrows the answer', () => {
    expect(exactly(ROUTES, { method: null, path: '/mutes' })).toHaveLength(1)
    expect(exactly(ROUTES, { method: 'GET', path: '/mutes' })).toEqual([])
  })

  it('Given a route of another app, when its row is written, then the app is marked', () => {
    expect(rowText(ROUTES[3])).toMatch(
      /^GET {4}\/ +src\/routes\/@operator\/index\.get\.ts {2}@operator$/,
    )
    expect(rowText(ROUTES[0])).not.toContain('@')
  })
})

describe('summary', () => {
  it('Given routes under one path and another app, when summarized, then each first segment shows its count and its shared directory', () => {
    const lines = summary(ROUTES).split('\n')
    expect(lines).toContain(`${'/mutes'.padEnd(26)}   3  src/routes/mutes/`)
    expect(lines).toContain(
      `${'@operator'.padEnd(26)}   1  src/routes/@operator/`,
    )
    expect(lines).toContain(`${'/robots.txt'.padEnd(26)}   1  src/routes/`)
    expect(lines.at(-1)).toMatch(/^5 routes, all files/)
  })
})

describe('what refers to a route', () => {
  it('Given a key with a method, when searched, then only routeOf calls with that key match', () => {
    const { call } = usePatterns({
      method: 'POST',
      path: '/mutes/:handle/release',
    })
    expect(
      call.test("routeOf('POST /mutes/:handle/release', { params })"),
    ).toBe(true)
    expect(call.test("routeOf('GET /mutes/:handle/release')")).toBe(false)
    expect(call.test('routeOf("POST /mutes/:handle/release")')).toBe(true)
  })

  it('Given a path with no method, when searched, then a key with any method matches', () => {
    const { call } = usePatterns({ method: null, path: '/mutes' })
    expect(call.test("routeOf('GET /mutes')")).toBe(true)
    expect(call.test("routeOf('GET /mutes/new')")).toBe(false)
  })

  it.each([
    ["'/mutes/x/release'", true],
    ['`/mutes/${handle}/release`', true],
    ['"/mutes/x/release?next=1"', true],
    ["'/mutes/new'", false],
    ["'/mutes/x/release/more'", false],
  ])(
    'Given the source %s, when a parameter route is searched as a string, then it matches: %s',
    (source, expected) => {
      const { written } = usePatterns({
        method: null,
        path: '/mutes/:handle/release',
      })
      expect(written.test(source)).toBe(expected)
    },
  )

  it('Given the root and the catch-all, when searched, then no string search is made', () => {
    expect(usePatterns({ method: null, path: '/' }).written).toBeNull()
    expect(usePatterns({ method: null, path: '*' }).written).toBeNull()
  })

  it('Given a route with dots in its path, when searched, then a dot is not any character', () => {
    const { written } = usePatterns({ method: null, path: '/robots.txt' })
    expect(written.test("'/robots.txt'")).toBe(true)
    expect(written.test("'/robotsxtxt'")).toBe(false)
  })
})

describe('enclosing', () => {
  it('Given a line inside a function, when asked, then the top-level name is returned', () => {
    const lines = [
      'const a = 1',
      'export async function load() {',
      '  return x',
      '}',
    ]
    expect(enclosing(lines, 2)).toBe('load')
    expect(enclosing(['  return x'], 0)).toBeNull()
    expect(
      enclosing(
        ['export const PATHS: Record<string, string> = {', "  a: '/a',"],
        1,
      ),
    ).toBe('PATHS')
  })
})

describe('findUses', () => {
  const sources = [
    {
      path: 'src/site/page.tsx',
      text: "export function Page() {\n  return routeOf('GET /mutes/new')\n}\n",
    },
    {
      path: 'public/share.js',
      text: "const url = '/mutes'\nfetch('/mutes/new')\n",
    },
    {
      path: 'src/routes/mutes/mutes.test.ts',
      text: "it('x', () => app.request('/mutes/new'))\n",
    },
  ]

  it('Given calls, written paths and tests, when a route is searched, then tests are listed apart and hits name their function', () => {
    const found = findUses(sources, { method: 'GET', path: '/mutes/new' })
    expect(found.calls).toEqual([
      {
        file: 'src/site/page.tsx',
        line: 2,
        text: "return routeOf('GET /mutes/new')",
        in: 'Page',
      },
    ])
    expect(found.paths.map((hit) => `${hit.file}:${hit.line}`)).toEqual([
      'public/share.js:2',
    ])
    expect(found.tests).toEqual(['src/routes/mutes/mutes.test.ts'])
  })

  it('Given a routeOf call whose key is on the next line, when a route is searched, then the call is found at the line of the call', () => {
    const text = "export const PATH = routeOf(\n  'GET /mutes/new',\n)\n"
    const { calls } = findUses([{ path: 'src/a.ts', text }], {
      method: 'GET',
      path: '/mutes/new',
    })
    expect(calls).toEqual([
      {
        file: 'src/a.ts',
        line: 1,
        text: 'export const PATH = routeOf(',
        in: 'PATH',
      },
    ])
  })

  it('Given a path after a template interpolation, when a route is searched, then the written path is found', () => {
    const text = 'const url = `${origin}/mutes/new`\n'
    const { paths } = findUses([{ path: 'src/a.ts', text }], {
      method: null,
      path: '/mutes/new',
    })
    expect(paths.map((hit) => hit.line)).toEqual([1])
  })

  it('Given a call inside the default export, when a route is searched, then it is placed in the default export and not in an earlier constant', () => {
    const text =
      "const constraints = {}\nexport default defineHandler((c) => {\n  return routeOf('GET /mutes/new')\n})\n"
    const { calls } = findUses([{ path: 'src/a.ts', text }], {
      method: 'GET',
      path: '/mutes/new',
    })
    expect(calls.map((hit) => hit.in)).toEqual(['default'])
  })

  it('Given a key built with a narrowed ${...}, when a route is searched, then the call is found', () => {
    const text = 'routeOf(`GET /covers/${language}/:rest`, { params })\n'
    const { calls } = findUses([{ path: 'src/a.ts', text }], {
      method: 'GET',
      path: '/covers/en/:rest',
    })
    expect(calls).toHaveLength(1)
  })

  it('Given a path that is another route of its own, when a parameter route is searched, then that path is not a use of it', () => {
    const sources = [{ path: 'src/a.ts', text: "const bot = '/help/bot'\n" }]
    const route = { method: null, path: '/help/:aim' }
    expect(findUses(sources, route).paths).toHaveLength(1)
    const others = [{ path: '/help/bot' }, { path: '/help/:aim' }]
    expect(findUses(sources, route, others).paths).toEqual([])
  })

  it('Given prose and a URL inside a longer string, when a parameter route is searched, then they are not paths written out', () => {
    const text =
      '// the URL segment: `/help/<aim>`\nconst agent = "bot (+https://x.test/help/bot)"\n'
    const route = { method: null, path: '/help/:aim' }
    expect(findUses([{ path: 'src/a.ts', text }], route).paths).toEqual([])
  })

  it('Given a test that writes an absolute URL, when a route is searched, then the test is listed', () => {
    const text = "fetch('https://example.test/mutes/new')\n"
    const { tests } = findUses([{ path: 'src/a.test.ts', text }], {
      method: null,
      path: '/mutes/new',
    })
    expect(tests).toEqual(['src/a.test.ts'])
  })

  it('Given no reference, when a route is searched, then the text says so', () => {
    const text = usesText(
      findUses(sources, { method: 'GET', path: '/nowhere' }),
    )
    expect(text).toBe(
      'routeOf() calls:\n  (none)\nPaths written out:\n  (none)\nTests: (none)',
    )
  })

  it('Given a file with many hits, when shown, then only three lines of it are printed', () => {
    const text =
      'x\n'.repeat(1) + Array.from({ length: 6 }, () => "'/a'").join('\n')
    const shown = usesText(
      findUses([{ path: 'src/a.ts', text }], { method: null, path: '/a' }),
    )
    expect(shown.match(/^ {4}\d+:/gm)).toHaveLength(3)
  })
})
