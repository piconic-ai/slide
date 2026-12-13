/**
 * The cached entrypoints of src/app/worker-routes.ts, as `ctx.exports` holds
 * them. `cf workers types` types `ctx.exports` from the configuration, which
 * cannot name the classes of the entry file (the configuration and `Env` would
 * refer to each other), so the names come from the entry file's own exports.
 * Each entrypoint is absent where there is none, as in tests.
 */
type EntrypointName = Exclude<keyof typeof import('./worker-routes'), 'default'>

export type CachedEntrypoint = {
  fetch: (request: Request) => Promise<Response>
}

export type CachedEntrypoints = Partial<
  Record<EntrypointName, CachedEntrypoint>
>

/** The entrypoints of an execution context; none when there is no context. */
export function cachedEntrypointsOf(
  ctx: ExecutionContext | undefined,
): CachedEntrypoints {
  return (ctx?.exports ?? {}) as unknown as CachedEntrypoints
}
