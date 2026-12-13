import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import config from '../cloudflare.config'
import {
  type ResolvedWorker,
  jsoncToJson,
  type WorkerConfig,
} from './worker-config'

/** Reads a Worker configuration, which is a JSONC file, for a test that checks a value in it. */
export function readWorkerConfig(path = 'wrangler.jsonc'): WorkerConfig {
  return JSON.parse(jsoncToJson(readFileSync(resolve(path), 'utf8')))
}

// vite.worker.config.ts uses the same two directories.
export const ASSETS_DIRECTORY: Record<string, string> = {
  production: 'public',
  'service-assets': 'dist/service-assets',
}

/** One mode of cloudflare.config.ts, resolved: the account and the Worker with its bindings. */
export async function resolvedConfig(
  mode: string,
): Promise<{ accountId?: string; worker: ResolvedWorker }> {
  return (await config({ mode, command: 'build' } as never)) as never
}

/** The Worker of one mode of cloudflare.config.ts, with its bindings resolved. */
export async function resolvedWorker(mode: string): Promise<ResolvedWorker> {
  return (await resolvedConfig(mode)).worker
}
