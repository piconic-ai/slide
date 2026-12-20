import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
// @ts-expect-error -- a plain ES module without type declarations
import { zodJitlessBanner } from './scripts/zod-jitless.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))

// Cached documents may still load the fixed /drop.js and /drop-core.js pair.
// Current pages use the hashed DropZone island and its deferred file helpers.
export default defineConfig({
  publicDir: false,
  // src/drops may import `@/zero/shared` (routeOf).
  resolve: { alias: { '@/zero': resolve(HERE, 'zero') } },
  build: {
    outDir: 'public',
    emptyOutDir: false,
    target: 'es2022',
    rollupOptions: {
      output: {
        banner: zodJitlessBanner,
      },
    },
    lib: {
      entry: resolve(HERE, 'src/drops/browser.ts'),
      formats: ['es'],
      fileName: () => 'drop-core.js',
    },
  },
})
