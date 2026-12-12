import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { jsoncToJson, type WorkerConfig } from './worker-config'

/** Reads a Worker configuration, which is a JSONC file, for a test that checks a value in it. */
export function readWorkerConfig(path = 'wrangler.jsonc'): WorkerConfig {
  return JSON.parse(jsoncToJson(readFileSync(resolve(path), 'utf8')))
}
