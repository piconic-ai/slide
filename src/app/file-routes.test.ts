import { Hono, type MiddlewareHandler } from 'hono'
import { expect, it } from 'vitest'
import { fileRoutesApp, mountFileRoutes } from './file-routes'

type Table = NonNullable<Parameters<typeof mountFileRoutes>[2]>

function mark(name: string): MiddlewareHandler<{ Bindings: Env }> {
  return async (c, next) => {
    c.header(name, 'yes')
    await next()
  }
}

const route: Table['fileRoutes'][number] = {
  app: 'main',
  method: 'GET',
  path: '/api/uploads/fail',
  constraints: null,
  early: false,
  handler: async () => {
    throw new Error('failure')
  },
  onError: (error, c) => c.text('route ' + error.message, 409),
}

const table: Table = {
  fileRoutes: [
    route,
    { ...route, path: '/api/uploads/plain', onError: null },
    { ...route, path: '/api/uploads', handler: async (c) => c.text('root') },
    { ...route, path: '/api/uploads/nested/fail' },
    { ...route, path: '/api/uploads-other' },
    { ...route, path: '/outside' },
  ],
  fileMiddlewares: [
    { app: 'main', path: '/api/*', handler: mark('ancestor') },
    { app: 'main', path: '/api/uploads/*', handler: mark('directory') },
    { app: 'main', path: '/api/uploads/nested/*', handler: mark('nested') },
  ],
}

function mounted() {
  const app = new Hono<{ Bindings: Env }>()
  app.onError((error, c) => c.text('app ' + error.message, 500))
  mountFileRoutes(app, 'main', table)
  return app
}

it('Given a route with onError, when it throws, then its handler responds', async () => {
  const response = await mounted().request('/api/uploads/fail')
  expect(response.status).toBe(409)
  expect(await response.text()).toBe('route failure')
})

it('Given a route without onError, when it throws, then the app responds', async () => {
  const response = await mounted().request('/api/uploads/plain')
  expect(response.status).toBe(500)
  expect(await response.text()).toBe('app failure')
})

it('Given directory middleware, when a route handles an error, then the middleware runs', async () => {
  const response = await mounted().request('/api/uploads/fail')
  expect(response.headers.get('directory')).toBe('yes')
})

it('Given a prefix, when requested twice, then the same app serves the exact match at root', async () => {
  const app = fileRoutesApp('/api/uploads', table)
  expect(fileRoutesApp('/api/uploads', table)).toBe(app)
  const response = await app.request('/')
  expect(await response.text()).toBe('root')
  expect(response.headers.has('nested')).toBe(false)
})

it('Given a prefix, when a path falls outside it, then the app returns 404', async () => {
  const app = fileRoutesApp('/api/uploads', table)
  for (const path of ['/outside', '/-other', '/api/uploads/fail'])
    expect((await app.request(path)).status).toBe(404)
})

it('Given a nested route, when it throws, then only middleware under the prefix and its onError run', async () => {
  const app = fileRoutesApp('/api/uploads', table)
  const response = await app.request('/nested/fail')
  expect(response.status).toBe(409)
  expect(await response.text()).toBe('route failure')
  expect(response.headers.has('ancestor')).toBe(false)
  expect(response.headers.get('directory')).toBe('yes')
  expect(response.headers.get('nested')).toBe('yes')
})

it('Given rows of two apps, when one app is mounted, then only its routes and middleware run', async () => {
  const both: Table = {
    fileRoutes: [
      {
        ...route,
        app: 'main',
        path: '/same',
        handler: async (c) => c.text('main'),
      },
      {
        ...route,
        app: 'operator',
        path: '/same',
        handler: async (c) => c.text('operator'),
      },
      {
        ...route,
        app: 'operator',
        path: '/only-operator',
        handler: async (c) => c.text('only'),
      },
    ],
    fileMiddlewares: [
      { app: 'main', path: '/*', handler: mark('main-guard') },
      { app: 'operator', path: '/*', handler: mark('operator-guard') },
    ],
  }
  const app = new Hono<{ Bindings: Env }>()
  mountFileRoutes(app, 'main', both, 'operator')
  const same = await app.request('/same')
  expect(await same.text()).toBe('operator')
  expect(same.headers.get('operator-guard')).toBe('yes')
  expect(same.headers.has('main-guard')).toBe(false)
  expect((await app.request('/only-operator')).status).toBe(200)
})
