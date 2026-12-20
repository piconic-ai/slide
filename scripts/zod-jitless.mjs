// zod 4 tries `new Function("")` once to see whether it may compile its checks.
// Service pages allow no eval, so the browser reports that try as a CSP
// violation (#1533). zod reads its settings from globalThis.__zod_globalConfig
// and skips the try under `jitless`. Set it on the existing object, before
// zod's own code in the chunk runs: zod keeps a reference to that object.
const BANNER = '(globalThis.__zod_globalConfig ??= {}).jitless = true;'

/** The banner for a chunk: only chunks that hold zod get it. */
export function zodJitlessBanner(chunk) {
  return chunk.moduleIds.some((id) => id.includes('/node_modules/zod/'))
    ? BANNER
    : ''
}
