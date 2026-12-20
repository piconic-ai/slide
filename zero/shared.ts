import type { RouteKey } from '../src/app/route-table.gen'

/** `'POST /mutes/:handle/release'` -> `'/mutes/:handle/release'`. */
type PathOf<K extends string> = K extends `${string} ${infer P}` ? P : never

/** `'/a/:x/b/:y'` -> `'x' | 'y'`. */
type ParamNames<P extends string> = P extends `${string}:${infer Rest}`
  ? Rest extends `${infer Name}/${infer Tail}`
    ? Name | ParamNames<`/${Tail}`>
    : Rest
  : P extends `${string}/*`
    ? '*'
    : never

type Options<K extends RouteKey> = {
  query?: Readonly<Record<string, string>>
} & ([ParamNames<PathOf<K>>] extends [never]
  ? { params?: never }
  : { params: Readonly<Record<ParamNames<PathOf<K>>, string>> })

type Args<K extends RouteKey> = [ParamNames<PathOf<K>>] extends [never]
  ? [options?: Options<K>]
  : [options: Options<K>]

/**
 * The URL of a route that is defined by a file under src/routes/. The key is
 * the route as `ls src/routes` shows it, so searching for the key finds every
 * place that links to or posts to the route. A typo in the key, or a missing
 * parameter, does not compile.
 *
 * It carries no route table, so a client component may use it.
 */
export function routeOf<K extends RouteKey>(
  key: K,
  ...[options]: Args<K>
): string {
  const path = key.slice(key.indexOf(' ') + 1)
  const params: Readonly<Record<string, string | undefined>> =
    options?.params ?? {}
  const filled = path.replace(/:[A-Za-z0-9]+|\*$/g, (token) => {
    const name = token === '*' ? token : token.slice(1)
    const value = params[name]
    if (value === undefined)
      throw new Error(`${key} needs the parameter ${name}`)
    if (name === '*') {
      if (value === '') throw new Error(`${key} needs a non-empty wildcard`)
      return value.split('/').map(encodeURIComponent).join('/')
    }
    return encodeURIComponent(value)
  })
  const query = new URLSearchParams(options?.query).toString()
  return query === '' ? filled : `${filled}?${query}`
}
