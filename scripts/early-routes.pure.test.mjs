import { expect, it } from 'vitest'
import {
  exportsEarly,
  exportsOnError,
  renderTable,
} from './route-table-rules.mjs'
import { splitRoutes } from './split-routes-plan.mjs'

const route = {
  method: 'GET',
  path: '/help/bot',
  module: '../routes/help/bot.get',
  early: true,
}

it('reads early from declarations and re-exports', () => {
  expect(exportsEarly('export const early = true')).toBe(true)
  expect(exportsEarly("export { default, early } from './page'")).toBe(true)
  expect(exportsEarly('export { flag as early }')).toBe(true)
  expect(exportsEarly('export { early as flag }')).toBe(false)
  expect(exportsEarly('// export const early = true')).toBe(false)
  expect(exportsEarly('export const earlyBird = true')).toBe(false)
})

it('uses the exported early value and defaults other routes to main', () => {
  expect(renderTable([route])).toContain('early as e0')
  expect(renderTable([route])).toContain('early: e0')
  expect(renderTable([{ ...route, early: false }])).toContain('early: false')
})

it('rejects early routes that would bypass directory middleware', () => {
  const middleware = { path: '/help/*', module: '../routes/help/_middleware' }
  for (const path of ['/help', '/help/bot', '/help/:aim/:slug']) {
    expect(() => renderTable([{ ...route, path }], [middleware])).toThrow(
      /early.*skip.*help\/_middleware/,
    )
  }
  const main = { ...route, early: false }
  const sibling = { ...route, path: '/helper', module: '../routes/helper' }
  expect(() => renderTable([main], [middleware])).not.toThrow()
  expect(() => renderTable([sibling], [middleware])).not.toThrow()
})

it('treats a leaf route as covered by the middleware of its own directory', () => {
  const middleware = {
    path: '/communities/new/*',
    module: '../routes/communities/new/_middleware',
  }
  const leaf = {
    method: 'GET',
    path: '/communities/new',
    module: '../routes/communities/new.get',
    early: true,
  }
  expect(() => renderTable([leaf], [middleware])).toThrow(/early.*skip/)
})

it('sees a middleware with a parameter that a static route can fall under', () => {
  const middleware = {
    path: '/communities/:id/*',
    module: '../routes/communities/[id]/_middleware',
  }
  const early = (path) => ({
    method: 'GET',
    path,
    module: '../routes/x',
    early: true,
  })
  expect(() => renderTable([early('/communities/new')], [middleware])).toThrow(
    /early.*skip/,
  )
  expect(() => renderTable([early('/communities')], [middleware])).not.toThrow()
  expect(() => renderTable([early('/other/new')], [middleware])).not.toThrow()
})

it('sees a wildcard route that reaches below a deeper middleware', () => {
  const middleware = {
    path: '/communities/:id/moderators/*',
    module: '../routes/communities/[id]/moderators/_middleware',
  }
  const route = {
    method: 'GET',
    path: '/communities/*',
    module: '../routes/communities/[...rest].get',
    early: true,
  }
  expect(() => renderTable([route], [middleware])).toThrow(/early.*skip/)
})

it('reads onError from a function declaration too', () => {
  expect(exportsOnError('export function onError(error, c) {}')).toBe(true)
  expect(exportsOnError('export async function onError(e, c) {}')).toBe(true)
  expect(exportsOnError('function onError() {}')).toBe(false)
})

it('counts only the literal true as early', () => {
  expect(exportsEarly('export const early = false')).toBe(false)
  expect(exportsEarly('export const early: boolean = true')).toBe(true)
})

it('marks each generated method but leaves shared code unmarked', () => {
  const options = {
    source: `
      const app = new Hono()
      const answer = (c) => c.text('ok')
      app.on(['GET', 'POST'], '/a', answer)
      app.get('/b', answer)
    `,
    sourcePath: 'src/example/routes.ts',
    app: 'app',
    mount: '/',
    shared: 'src/example/shared-routes.ts',
    outDir: 'src/routes',
  }
  const { files, problems } = splitRoutes({ ...options, early: true })
  expect(problems).toEqual([])
  expect(files).toHaveLength(4)
  for (const { path, text } of files)
    expect(exportsEarly(text)).toBe(path !== options.shared)
  for (const { text } of splitRoutes(options).files)
    expect(exportsEarly(text)).toBe(false)
})
