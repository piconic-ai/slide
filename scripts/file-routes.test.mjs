import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'
import { currentTable } from './route-table.mjs'
import { legalKinds, legalPath } from '../src/site/legal-paths'
import { exportsEarly, fileRoute, middlewareOf } from './route-table-rules.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

const below = (dir) =>
  readdirSync(join(ROOT, dir), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) =>
      join(entry.parentPath, entry.name)
        .slice(ROOT.length + 1)
        .replaceAll('\\', '/'),
    )
    .sort()

const routeFiles = below('src/routes').filter(
  (path) => fileRoute(path.slice('src/routes/'.length)) !== null,
)

describe('the files under src/routes/', () => {
  it('Given the directory, when its files are named, then each is a route, a test, or a helper', () => {
    const errors = below('src/routes')
      .map((path) => {
        const relative = path.slice('src/routes/'.length)
        return middlewareOf(relative) ?? fileRoute(relative)
      })
      .filter((route) => route instanceof Error)
      .map((error) => error.message)
    expect(errors).toEqual([])
  })

  it('Given the files, when the table is generated, then src/app/route-table.gen.ts is up to date', () => {
    expect(readFileSync(join(ROOT, 'src/app/route-table.gen.ts'), 'utf8')).toBe(
      currentTable(),
    )
  })

  function hasMiddlewareDefault(path, source) {
    const file = ts.createSourceFile(
      path,
      source,
      ts.ScriptTarget.Latest,
      true,
      path.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
    )
    return file.statements.some(
      (statement) =>
        (ts.isExportAssignment(statement) && !statement.isExportEquals) ||
        (ts.isFunctionDeclaration(statement) &&
          statement.modifiers?.some(
            (modifier) => modifier.kind === ts.SyntaxKind.DefaultKeyword,
          )),
    )
  }

  it.each([
    ['export default async function guard() {}', true],
    ['export default function guard() {}', true],
    ['export function guard() {}', false],
  ])(
    'Given %s, when middleware exports are checked, then default export detection returns %s',
    (source, expected) => {
      expect(hasMiddlewareDefault('_middleware.ts', source)).toBe(expected)
    },
  )

  it('Given middleware files, when their exports are read, then each has a default export', () => {
    const wrong = below('src/routes').filter((path) => {
      const middleware = middlewareOf(path.slice('src/routes/'.length))
      if (!middleware || middleware instanceof Error) return false
      return !hasMiddlewareDefault(path, readFileSync(join(ROOT, path), 'utf8'))
    })
    expect(wrong, 'export default in each middleware file').toEqual([])
  })

  it('Given a route file, when its default export is read, then it is a defineHandler', () => {
    const modules = new Map(
      routeFiles.map((path) => [path.replace(/\.tsx?$/, ''), path]),
    )

    function reexportTarget(file) {
      for (const statement of file.statements) {
        if (!ts.isExportDeclaration(statement) || statement.isTypeOnly) continue
        const { exportClause, moduleSpecifier } = statement
        if (!moduleSpecifier || !ts.isStringLiteral(moduleSpecifier)) continue
        if (!exportClause || !ts.isNamedExports(exportClause)) continue
        const sharesDefault = exportClause.elements.some(
          (item) =>
            !item.isTypeOnly &&
            item.name.text === 'default' &&
            (item.propertyName ?? item.name).text === 'default',
        )
        const sibling = /^\.\/([^/\\]+)$/.exec(moduleSpecifier.text)
        if (sharesDefault && sibling)
          return modules.get(join(file.fileName, '..', sibling[1]))
      }
    }

    function hasHandler(path, seen = new Set()) {
      if (seen.has(path)) return false
      seen.add(path)
      const file = ts.createSourceFile(
        path,
        readFileSync(join(ROOT, path), 'utf8'),
        ts.ScriptTarget.Latest,
        true,
        path.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
      )
      const exported = file.statements.find(ts.isExportAssignment)
      if (!exported) {
        const target = reexportTarget(file)
        return target !== undefined && hasHandler(target, seen)
      }
      if (exported.isExportEquals) return false
      let call = exported.expression
      // defineHandler({ ... })(handler) is a call of a call.
      if (ts.isCallExpression(call) && ts.isCallExpression(call.expression))
        call = call.expression
      return (
        ts.isCallExpression(call) &&
        ts.isIdentifier(call.expression) &&
        call.expression.text === 'defineHandler'
      )
    }
    const wrong = routeFiles.filter((path) => !hasHandler(path))
    expect(
      wrong,
      'export default defineHandler(...) in each route file',
    ).toEqual([])
  })
})

/**
 * Only path tables (including middleware patterns), unbundled scripts and
 * links to routes without files may use literal paths. Use routeOf for links
 * to file routes.
 */
const KNOWN = {
  // This plain script runs without a build and cannot import routeOf.
  'public/share.js': [
    '/account/delete',
    '/api/session',
    '/auth/logout',
    '/follows',
    '/link',
    '/login',
    '/mutes',
    '/my/communities',
    '/my/slides',
    '/notifications',
    '/settings',
  ],
  'src/app/routes.tsx': [
    // Global middleware matches a wildcard across all sticky note endpoints.
    '/api/sticky-notes',
  ],
  // The comment compares handle validation with the welcome form.
  'src/communities/new-form.ts': ['/welcome'],
  // The parser checks the raw prefix before decoding any path segments.
  'src/covers/translated-image-shot.ts': ['/covers'],
  // The operator host registers its own robots.txt handler.
  'src/operator/routes.ts': ['/robots.txt'],
  // Operator forms use literal actions because the route is not a file yet.
  'src/communities/operator-page.tsx': ['/communities'],
  // Operator handlers register paths because the route is not a file yet.
  'src/communities/operator-routes.ts': ['/communities'],
  // MCP selects the upload route group by its mount prefix.
  'src/mcp/receive-api.ts': ['/api/uploads'],
  // Test clients select route groups by their mount prefixes.
  'src/uploads/test-api.ts': ['/api/slides', '/api/uploads'],
  // The browser test matches a URL fragment across translation requests.
  'src/share/test-reading-translation.ts': ['/api/public/translations'],
  // These comments describe the URL format of help aims and articles.
  'src/help/aims.ts': ['/help'],
  'src/help/article.ts': ['/help'],
  // Article prose describes how to reach other articles and related pages.
  'src/help/articles/': ['/contact', '/help', '/privacy', '/terms'],
  // In these help articles the text shows the path to readers.
  'src/help/articles/community/community-admins.tsx': ['/my/communities'],
  'src/help/articles/community/create-community.tsx': [
    '/communities',
    '/my/communities',
  ],
  // The welcome gate lists prefixes that are open before sign-in.
  'src/auth/welcome-middleware.ts': [
    '/covers',
    '/login',
    '/mcp',
    '/oembed',
    '/welcome',
  ],
  // The frame policy comment describes the timeline embed prefix.
  'src/decks/pages.ts': ['/embed'],
  // These comments describe the raw address that follows the link prefix.
  'src/links/link-address.ts': ['/link'],
  // The missing-page comment explains why the address is not a destination.
  'src/links/link-missing-page.tsx': ['/link'],
  // The language switch comment shows how to return to the original address.
  'src/links/link-page-shared-routes.ts': ['/link'],
  // The privacy inventory names the pages that expose an email address.
  'src/privacy/email-exposure.ts': [
    '/account/export/account.json',
    '/login',
    '/settings',
  ],
  // Error reports mask signed file URLs by prefix and show only the route pattern.
  'src/site/error-pages.tsx': ['/mcp'],
  // The indexing policy lists private prefixes and documents public link pages.
  'src/site/indexing.ts': ['/link', '/settings', '/uploads'],
  // The comment explains which query belongs to the external address.
  'src/site/lang.ts': ['/link'],
  // These prefixes require a full page load outside the client router.
  'src/site/router-policy.ts': [
    '/embed',
    '/login',
    '/mcp',
    '/oembed',
    '/uploads',
    '/welcome',
  ],
  // Rate limits match path prefixes as well as individual routes.
  'src/site/rate-limit-policy.ts': [
    '/api/uploads',
    '/blocks',
    '/communities',
    '/covers',
    '/embed',
    '/follows',
    '/login',
    '/mutes',
    '/notifications',
    '/reports',
    '/welcome',
  ],
  // The email exposure checks use a table of concrete request paths.
  'src/site/test-no-email-pages.ts': [
    '/__mock/luma/ics/get',
    '/_offline/evict',
    '/account/export/picture-small',
    '/account/export/picture',
    '/api/home',
    '/api/public/communities',
    '/api/public/slides',
    '/api/session',
    '/api/slides',
    '/api/sticky-notes',
    '/api/uploads',
    '/api/viewer-lists',
    '/auth/owner',
    '/avatars',
    '/blocks',
    '/communities',
    '/contact',
    '/covers',
    '/embed',
    '/events',
    '/follows',
    '/goodbye',
    '/help',
    '/link',
    '/login',
    '/mutes',
    '/my/communities',
    '/my/slides',
    '/my/sticky-notes',
    '/notifications',
    '/oembed',
    '/privacy',
    '/reports',
    '/robots.txt',
    '/start',
    '/terms',
    '/uploads',
    '/view',
    '/welcome',
  ],
}

describe('the places that link to a route that is a file', () => {
  it('Given the sources, when they are read, then only the recorded ones write the path by hand', () => {
    // The static head of each route's path: the segments before the first
    // parameter or wildcard (/api/sticky-notes for /api/sticky-notes/:id). A
    // route at the root has none, so it names no prefix.
    const staticHead = (path) =>
      path
        .split('/')
        .filter(Boolean)
        .reduce(
          (head, segment) =>
            head.done || /^[:*]/.test(segment)
              ? { ...head, done: true }
              : { ...head, path: head.path + '/' + segment },
          { path: '', done: false },
        ).path
    const heads = [
      ...new Set(
        routeFiles
          .map((path) => {
            const relative = path.slice('src/routes/'.length)
            return middlewareOf(relative) ?? fileRoute(relative)
          })
          // A misnamed file is reported by the first test.
          .filter((route) => !(route instanceof Error))
          .map((route) => staticHead(route.path))
          .filter(Boolean),
      ),
    ]
    // /mutes covers /mutes/new, so only the shortest heads are searched for.
    const prefixes = heads.filter(
      (head) => !heads.some((other) => head.startsWith(other + '/')),
    )
    const sources = [
      ...below('src'),
      ...below('components'),
      'public/share.js',
    ].filter(
      (path) =>
        /\.(tsx?|js)$/.test(path) &&
        !/\.(test|spec)\./.test(path) &&
        !path.startsWith('src/routes/') &&
        path !== 'src/app/route-table.gen.ts',
    )
    const directories = Object.keys(KNOWN).filter((key) => key.endsWith('/'))
    const found = {}
    for (const path of sources) {
      const text = readFileSync(join(ROOT, path), 'utf8')
      const hits = prefixes.filter((prefix) =>
        new RegExp('([\'"`])' + prefix + '(?=[/?#\'"`]|\\$\\{)').test(text),
      )
      for (const hit of hits) {
        const key =
          directories.find(
            (dir) => path.startsWith(dir) && KNOWN[dir].includes(hit),
          ) ?? path
        const recorded = (found[key] ??= [])
        if (!recorded.includes(hit)) recorded.push(hit)
      }
    }
    // A directory must match at least one file, just like an exact key.
    for (const dir of directories) {
      expect(found[dir], dir).toBeDefined()
      found[dir].sort()
    }
    expect(found).toEqual(KNOWN)
  })
})

describe('the pages that stay readable during maintenance', () => {
  const earlyGets = routeFiles
    .filter((path) => exportsEarly(readFileSync(join(ROOT, path), 'utf8')))
    .map((path) => fileRoute(path.slice('src/routes/'.length)))
    .filter((route) => route.app === 'main' && route.method === 'GET')
    .map((route) => route.path)

  it.each(legalKinds)(
    'Given the legal kind %s, when the routes are read, then its page is registered before the gates',
    (kind) => {
      expect(earlyGets).toContain(legalPath(kind))
    },
  )

  it('Given help, robots.txt and goodbye, when the routes are read, then they are registered before the gates', () => {
    expect(earlyGets).toEqual(
      expect.arrayContaining([
        '/help',
        '/help/bot',
        '/help/:aim',
        '/help/:aim/:slug',
        '/robots.txt',
        '/goodbye',
      ]),
    )
  })
})
