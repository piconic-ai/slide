/** The cached entrypoint holding stored bytes, from ctx.exports. */
export type CachedFiles = Readonly<{
  fetch(request: Request): Promise<Response>
}>

export type ContentEnv = {
  Bindings: Env
  Variables: { deploymentId: string; cachedFiles: CachedFiles | null }
}
