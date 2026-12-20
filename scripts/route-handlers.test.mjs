import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'
import { bareRoutes } from './route-handlers.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

/**
 * Only dispatchers that are not themselves handlers belong here. This list
 * only shrinks. Remove entries when dispatchers disappear and move them on
 * renames or splits. Never add a route to make the check pass.
 */
const KNOWN = {
  // Calls the module-level answerShare handler for share paths and passes
  // other paths to later routes with next().
  'src/share/routes.ts': ['GET *'],
}

/**
 * Registers the generated table of src/routes/. Each of those files is checked
 * to export a defineHandler in file-routes.test.mjs, so the registration is
 * not judged here.
 */
const FROM_TABLE = 'src/app/file-routes.ts'

it('Given the src tree, when routes are checked, then only recorded dispatchers skip defineHandler', () => {
  const paths = readdirSync(join(ROOT, 'src'), { recursive: true })
    .map((file) => 'src/' + file.replaceAll('\\', '/'))
    .filter(
      (path) =>
        /\.tsx?$/.test(path) &&
        !/\.(test|spec)\.[^/]+$/.test(path) &&
        path !== FROM_TABLE,
    )
    .sort()
  const found = Object.fromEntries(
    paths
      .map((path) => [
        path,
        bareRoutes(readFileSync(join(ROOT, path), 'utf8'), path),
      ])
      .filter(([, routes]) => routes.length > 0),
  )
  expect(
    found,
    'Wrap the handler with defineHandler from src/app/handler-routes.ts',
  ).toEqual(KNOWN)
})
