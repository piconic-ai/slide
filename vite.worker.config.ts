import { existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { cloudflare } from '@cloudflare/vite-plugin'
import { bindings } from 'cf/config'
// @ts-expect-error -- a plain ES module without type declarations
import { devVars, persistStateOf } from './scripts/dev-vars.mjs'
import { defineConfig } from 'vite'

const HERE = dirname(fileURLToPath(import.meta.url))
const EXTENSIONS = ['.tsx', '.ts', '.jsx', '.js', '/index.tsx', '/index.ts']

function firstExisting(base: string) {
  return EXTENSIONS.map((extension) => base + extension).find((path) =>
    existsSync(path),
  )
}

// Builds a Worker, and the files it serves, into the Build Output that
// `cf deploy --prebuilt` reads (.cloudflare/output/v1). The settings of the
// Worker are in cloudflare.config.ts; this file adds what Vite decides.
//
// The default mode is the application Worker, whose assets are `public/`.
// Mode `service-assets` is the Worker that serves the hashed files of earlier
// releases, whose assets are `dist/service-assets/`. Both need `pnpm build`
// first: it writes the files they serve. The Build Output has one place, so
// build and deploy the two one after the other.
export default defineConfig(({ mode, command }) => ({
  publicDir: mode === 'service-assets' ? 'dist/service-assets' : 'public',
  // The Cloudflare plugin builds the Worker as the `ssr` environment, which
  // Vite leaves unminified; a smaller Worker starts faster. Source maps keep
  // stack traces readable: `cf deploy` uploads the maps it finds in the Build
  // Output. The plugin emits them only for a Worker with observability on, so
  // they are asked for here, for both Workers. The client environment is left
  // alone: its files are public, and a map there would be served.
  environments: { ssr: { build: { minify: true, sourcemap: true } } },
  plugins: [
    {
      // Mirrors the `@/components/*` paths of tsconfig.json: the compiled
      // server template first, the source as the fallback.
      name: 'slide-components-alias',
      enforce: 'pre',
      resolveId(id) {
        if (id.startsWith('@/zero/'))
          return (
            firstExisting(resolve(HERE, 'zero', id.slice('@/zero/'.length))) ??
            null
          )
        if (!id.startsWith('@/components/')) return null
        const rest = id.slice('@/components/'.length)
        return (
          firstExisting(resolve(HERE, 'dist/components', rest)) ??
          firstExisting(resolve(HERE, 'components', rest)) ??
          null
        )
      },
    },
    // Bindings that name a remote resource (Workers AI) are not reached while
    // building.
    cloudflare({
      // The plugin also writes .cloudflare/types/index.d.ts; without the
      // runtime types, it is the file `cf workers types --no-include-runtime`
      // writes at the end of `pnpm build`, and @cloudflare/workers-types
      // stays the one source of the runtime's declarations.
      types: { includeRuntime: false },
      remoteBindings: false,
      persistState: persistStateOf(process.env),
      ...(command === 'serve' && {
        config: (loaded) => ({
          ...loaded,
          worker: {
            ...loaded.worker,
            env: {
              ...loaded.worker.env,
              ...Object.fromEntries(
                Object.entries(
                  devVars(process.env) as Record<string, string>,
                ).map(([name, value]) => [name, bindings.text(value)]),
              ),
            },
          },
        }),
      }),
    }),
  ],
}))
