import {
  delayMs,
  placeOfD1,
  type Place,
  type RegionDelays,
} from './latency-plan'

type Destination =
  | { kind: 'd1'; place: Place; sqls: string[] }
  | { kind: 'r2'; place: 'r2'; sqls?: never }
export type Trip = Destination & {
  delayMs: number
  startedAt: number
  endedAt: number
}

type Options = {
  delays: RegionDelays
  seed: string
  wait: (ms: number) => Promise<void>
  now: () => number
}

type Travel = <T>(
  destination: Destination,
  call: () => Promise<T>,
) => Promise<T>

function forward(target: object, property: PropertyKey) {
  const value = Reflect.get(target, property, target)
  return typeof value === 'function' ? value.bind(target) : value
}

function delayingDatabase(database: D1Database, travel: Travel) {
  const statements = new WeakMap<
    D1PreparedStatement,
    { inner: D1PreparedStatement; sql: string }
  >()

  function wrap(
    target: D1Database | D1DatabaseSession,
    constraint: string | null,
  ): D1Database | D1DatabaseSession {
    const destination = (sqls: string[]): Destination => ({
      kind: 'd1',
      place: placeOfD1(constraint, sqls),
      sqls,
    })

    function statement(
      inner: D1PreparedStatement,
      sql: string,
    ): D1PreparedStatement {
      const wrapped = new Proxy(inner, {
        get(source, property) {
          if (property === 'bind')
            return (...args: unknown[]) => statement(source.bind(...args), sql)
          const value = forward(source, property)
          if (
            property === 'all' ||
            property === 'run' ||
            property === 'first' ||
            property === 'raw'
          )
            return (...args: unknown[]) =>
              travel(destination([sql]), () => value(...args))
          return value
        },
      })
      statements.set(wrapped, { inner, sql })
      return wrapped
    }

    return new Proxy(target, {
      get(source, property) {
        if (property === 'prepare')
          return (sql: string) => statement(source.prepare(sql), sql)
        if (property === 'withSession' && source === database)
          return (next?: string) =>
            wrap(database.withSession(next), next ?? 'first-unconstrained')
        if (property === 'batch')
          return (batch: D1PreparedStatement[]) => {
            const entries = batch.map((item) => {
              const entry = statements.get(item)
              if (!entry)
                throw new TypeError(
                  'Expected a statement from the delayed database',
                )
              return entry
            })
            return travel(destination(entries.map((entry) => entry.sql)), () =>
              source.batch(entries.map((entry) => entry.inner)),
            )
          }
        return forward(source, property)
      },
    })
  }

  return wrap(database, null) as D1Database
}

const operations = new Set([
  'get',
  'head',
  'put',
  'delete',
  'list',
  'uploadPart',
  'complete',
  'abort',
])

function delayingBucket<T extends R2Bucket | R2MultipartUpload>(
  bucket: T,
  travel: Travel,
): T {
  return new Proxy(bucket, {
    get(target, property) {
      const value = forward(target, property)
      // Resuming constructs a handle synchronously. Its operations go to R2.
      if (property === 'resumeMultipartUpload')
        return (...args: unknown[]) => delayingBucket(value(...args), travel)
      if (property === 'createMultipartUpload')
        return async (...args: unknown[]) => {
          const upload = await travel<R2MultipartUpload>(
            { kind: 'r2', place: 'r2' },
            () => value(...args),
          )
          return delayingBucket(upload, travel)
        }
      if (operations.has(String(property)))
        return (...args: unknown[]) =>
          travel({ kind: 'r2', place: 'r2' }, () => value(...args))
      return value
    },
  })
}

export function delaying(env: Env, { delays, seed, wait, now }: Options) {
  const trips: Trip[] = []
  const travel: Travel = async (destination, call) => {
    const startedAt = now()
    const ms = delayMs(delays[destination.place], seed, trips.length)
    const trip = { ...destination, delayMs: ms, startedAt, endedAt: startedAt }
    trips.push(trip)
    try {
      await wait(ms)
      return await call()
    } finally {
      trip.endedAt = now()
    }
  }
  return {
    env: {
      ...env,
      DB: delayingDatabase(env.DB, travel),
      UPLOADS: delayingBucket(env.UPLOADS, travel),
    } as Env,
    trips,
    reset() {
      trips.length = 0
    },
  }
}
