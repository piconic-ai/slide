import { resolve } from 'node:path'
import { defineConfig, runnerImport, type Plugin, type UserConfig } from 'vite'
import serviceWorker from '../vite.worker.config'
import settings from './cloudflare.config'

const HERE = import.meta.dirname
const SAMPLE = 'virtual:preview-sample'

/**
 * Makes the sample with the build, so that its dates count back from now. The deploy gives
 * the time, to know its build again (preview-site/deploy.mjs).
 */
const sample = (origin: string): Plugin => ({
  name: 'slide-preview-sample',
  resolveId: (id) => (id === SAMPLE ? `\0${SAMPLE}` : null),
  async load(id) {
    if (id !== `\0${SAMPLE}`) return null
    // Read by a runner of its own: the schema asks for `@/zero`, which Node does not know.
    const { module } = await runnerImport<typeof import('./sample/build')>(
      resolve(HERE, 'sample/build.ts'),
      {
        configFile: false,
        resolve: { alias: { '@/zero': resolve(HERE, '../zero') } },
      },
    )
    const madeAt = Number(process.env.SLIDE_PREVIEW_MADE_AT) || undefined
    return `export default ${JSON.stringify(module.buildSample(origin, madeAt))}`
  },
})

// Builds the Worker `slide-preview` as the service's own Worker is built, from the
// settings beside this file, into preview-site/.cloudflare/output/v1. `pnpm build` first:
// it writes the files that are served.
export default defineConfig((env) => {
  const service = (serviceWorker as (context: typeof env) => UserConfig)({
    ...env,
    mode: 'production',
  })
  return {
    ...service,
    root: HERE,
    publicDir: '../public',
    plugins: [
      sample(settings.worker.env.PUBLIC_ORIGIN.value),
      ...(service.plugins ?? []),
    ],
  }
})
