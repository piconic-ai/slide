import { expect, test } from 'vitest'
import { japaneseOutside } from './test-japanese'
import { errorJson, errorContent, errorStatus, loggedPath } from './error-pages'

test.each([
  ['not_found', 404],
  ['server_error', 500],
] as const)(
  'Given %s, When answered, Then the status is %i',
  (kind, status) => {
    expect(errorStatus(kind)).toBe(status)
    expect(errorJson(kind).code).toBe(kind)
  },
)

test.each(['not_found', 'server_error'] as const)(
  'Given %s, When the error is rendered in English, Then its content is in English and points to the top',
  (kind) => {
    const { title, body } = errorContent(kind, 'en')
    expect(japaneseOutside(String(body))).toEqual([])
    expect(String(body)).toContain('<h1>' + title + '</h1>')
    expect(String(body)).toContain('href="/"')
  },
)

test.each([
  ['/mcp/files/abc.def', '/mcp/files/:value'],
  ['/mcp/files/', '/mcp/files/:value'],
  ['/mcp/files/a/b', '/mcp/files/:value'],
  ['/mcp', '/mcp'],
  ['/mcp/filesystem', '/mcp/filesystem'],
  ['/my/slides/talk', '/my/slides/talk'],
])(
  'F35-AC41: Given the path %s, When an error is logged, Then it is named as %s',
  (path, logged) => {
    expect(loggedPath(path)).toBe(logged)
  },
)
