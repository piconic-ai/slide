import { expect, it } from 'vitest'
import { bareRoutes } from './route-handlers.mjs'

const app = 'const app = new Hono<Env>()\n'

it('Given wrapped and bare handlers, when checked, then only bare routes are listed in order', () => {
  expect(
    bareRoutes(
      app +
        `
    app.post('/b', async c => c.text('ok'))
    app.get('/a', defineHandler(h))
    app.delete('/c', h)
  `,
    ),
  ).toEqual(['DELETE /c', 'POST /b'])
})

it('Given handler options, when checked, then the curried handler is accepted', () => {
  expect(
    bareRoutes(app + "app.put('/a', defineHandler({ param })(h))"),
  ).toEqual([])
})

it('Given middleware, when checked, then only the last argument matters', () => {
  expect(
    bareRoutes(
      app +
        `
    app.patch('/a', auth, defineHandler(h))
    app.patch('/b', defineHandler(auth), h)
  `,
    ),
  ).toEqual(['PATCH /b'])
})

it('Given a multiline registration in TSX, when checked, then the bare handler is found', () => {
  expect(
    bareRoutes(
      `
    const routes = factory.createApp()
    routes.options(
      '/view',
      c => c.html(<div />),
    )
  `,
      'routes.tsx',
    ),
  ).toEqual(['OPTIONS /view'])
})

it('Given a template path, when checked, then its source is preserved', () => {
  expect(bareRoutes(app + 'app.all(`/${prefix}/:id`, h)')).toEqual([
    'ALL `/${prefix}/:id`',
  ])
})

it('Given on registrations, when checked, then each bare method is listed', () => {
  expect(
    bareRoutes(
      app +
        `
    app.on(['post', 'GET'], path, auth, h)
    app.on('put', '/a', h)
    app.on(['PATCH'], path, defineHandler(h))
  `,
    ),
  ).toEqual(['GET path', 'POST path', 'PUT /a'])
})

it('Given chained registrations, when checked, then each call is checked independently', () => {
  expect(
    bareRoutes(
      "const r = new Hono(); r.get('/', h).post('/', defineHandler(h)).put('/', h)",
    ),
  ).toEqual(['GET /', 'PUT /'])
})

it('Given routes chained from new Hono, when checked, then bare registrations are found', () => {
  expect(
    bareRoutes(`
    export const r = new Hono<E>().get('/x', (c) => c.text(''))
    new Hono().use(mw).post('/y', h)
  `),
  ).toEqual(['GET /x', 'POST /y'])
})

it('Given apps initialized through use and basePath, when checked, then their routes are found', () => {
  expect(
    bareRoutes(`
    const homeSite = new Hono().use(mw)
    const api = new Hono().basePath('/api')
    homeSite.get('/', h)
    api.post('/items', h)
  `),
  ).toEqual(['GET /', 'POST /items'])
})

it('Given createApp chains, when checked, then direct and named app routes are found', () => {
  expect(
    bareRoutes(`
    factory.createApp().get('/x', h)
    const api = factory.createApp().basePath('/api').use(mw)
    api.get('/y', h)
  `),
  ).toEqual(['GET /x', 'GET /y'])
})

it('Given use and route chains on an app, when checked, then only registrations are listed', () => {
  expect(
    bareRoutes(
      app +
        `
    app.use(mw).get('/x', h)
    app.route('/', sub).get('/y', h)
    app.use('*', mw).basePath('/api').get('/z', defineHandler(h))
  `,
    ),
  ).toEqual(['GET /x', 'GET /y'])
})

it.each([
  'for (const app of apps)',
  'for (const app in apps)',
  'for (let app = 0;;)',
  'try {} catch (app)',
])(
  'Given %s, when checked, then only the outer app registration is found',
  (statement) => {
    expect(
      bareRoutes(
        app +
          `
    ${statement} { app.get('/inner', h) }
    app.get('/outer', h)
  `,
      ),
    ).toEqual(['GET /outer'])
  },
)

it('Given Hono parameters, when checked, then only their own registrations are found', () => {
  expect(
    bareRoutes(`
    function mount(r: Hono<Env>) { r.get('/a', h) }
    function other(r: Map<string, string>) { r.get('/b', h) }
    const add = (r: Hono) => r.post('/c', h)
  `),
  ).toEqual(['GET /a', 'POST /c'])
})

it('Given named handlers, when checked, then only constants bound to defineHandler are accepted', () => {
  expect(
    bareRoutes(
      app +
        `
    const read = defineHandler(h)
    const write = defineHandler({ param })(h)
    let mutable = defineHandler(h)
    const other = factory.defineHandler(h)
    app.get('/', read)
    app.post('/', write)
    app.put('/', mutable)
    app.delete('/', other)
  `,
    ),
  ).toEqual(['DELETE /', 'PUT /'])
})

it('Given other receivers, when checked, then unrelated calls are ignored', () => {
  expect(
    bareRoutes(
      app +
        `
    c.req.get('x')
    new Map().get('k')
    headers.get('x', fallback)
    c.app.get('/', h)
    app.use('*', middleware)
  `,
    ),
  ).toEqual([])
})

it('Given no Hono app, when checked, then no routes are reported', () => {
  expect(bareRoutes("const app = new Router(); app.get('/', h)")).toEqual([])
})

it('Given registrations without a path, when checked, then bare handlers on the current path are listed', () => {
  expect(
    bareRoutes(
      app +
        `
    app.get(c => c.text('ok'))
    app.post(async function (c) { return c.text('ok') }, h)
    app.put(defineHandler(h))
    app.patch(defineHandler(mw), h)
  `,
    ),
  ).toEqual([
    'GET (current path)',
    'PATCH (current path)',
    'POST (current path)',
  ])
})
