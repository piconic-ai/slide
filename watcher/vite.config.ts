import { cloudflare } from '@cloudflare/vite-plugin'
import { defineConfig } from 'vite'

// Builds the watcher into the Build Output that `cf deploy --prebuilt` reads
// (watcher/.cloudflare/output/v1). The settings are in cloudflare.config.ts.
// `vite build watcher` for the watcher, `vite build watcher --mode check` for
// the copy that checks a notice reaches Discord.
export default defineConfig({
  plugins: [cloudflare({ remoteBindings: false })],
})
