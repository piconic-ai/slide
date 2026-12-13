import { existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { cloudflare } from '@cloudflare/vite-plugin'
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
export default defineConfig(({ mode }) => ({
  publicDir: mode === 'service-assets' ? 'dist/service-assets' : 'public',
  plugins: [
    {
      // Mirrors the `@/components/*` paths of tsconfig.json: the compiled
      // server template first, the source as the fallback.
      name: 'slide-components-alias',
      enforce: 'pre',
      resolveId(id) {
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
    cloudflare({ remoteBindings: false }),
  ],
}))
