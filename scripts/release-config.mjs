import { join } from 'node:path'
import { loadAndParseConfig } from '@cloudflare/config'

/**
 * The settings of the Worker of `mode`, as cf and the Vite plugin read them.
 * The file is evaluated, not parsed as text: it is TypeScript, and its mode
 * selects the Worker. Rejects with the original error when it cannot be read.
 */
export async function loadWorkerConfig(mode, cwd = process.cwd()) {
  const { config } = await loadAndParseConfig(
    join(cwd, 'cloudflare.config.ts'),
    {
      mode,
      isPreview: false,
    },
  )
  return config
}
