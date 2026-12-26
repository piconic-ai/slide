import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import { barefoot } from '@barefootjs/hono/vite'
// @ts-expect-error -- a plain ES module without type declarations
import { renderHome } from './scripts/home-ssg.mjs'

// @ts-expect-error -- build helpers run as native ES modules
import { serviceCssInputs, writeServiceCss } from './scripts/service-css.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))

export default defineConfig({
  base: '/components/',
  resolve: {
    // Mirrors tsconfig.json's `@/components/*` path mapping — Vite's
    // dev-server dependency pre-scan parses raw source directly (before
    // this plugin's own `transform` hook runs) and has no notion of
    // tsconfig `paths` without this. Points at the SOURCE tree (not
    // `dist/components`, the compiled SSR output tsconfig also maps):
    // Vite's client bundler only ever needs to resolve a part's
    // `@/components/ui/button` import to a real `.tsx` file
    // to bundle, which is always the source one.
    alias: {
      '@/components': resolve(HERE, 'components'),
      '@/zero': resolve(HERE, 'zero'),
    },
  },
  // `build.outDir` (`public/components`) is itself a subdirectory of
  // `public/` — Vite's own default `publicDir` behavior would copy
  // `public/`'s OTHER contents (styles.css, tokens.css, favicon.svg,
  // uno.css) into `public/components` too, which nothing reads (Workers
  // Assets already serves them straight from `public/` itself) and
  // which `emptyOutDir` would then immediately churn on the next build.
  publicDir: false,
  build: {
    outDir: 'public/components',
    emptyOutDir: true,
    rollupOptions: {
      // The legacy profile script imports the image module by its public names.
      preserveEntrySignatures: 'exports-only',
      // The client of every page, which moves between pages inside the
      // frame. It is built here, with the components, so it shares their
      // runtime; PageScripts names it by a path that does not change.
      input: {
        router: resolve(HERE, 'src/site/router-client.ts'),
        'picture-client': resolve(HERE, 'src/profile/picture-client.ts'),
        // Before the page of a slide is drawn (src/share/opened-slide-page.tsx).
        'opened-slide': resolve(HERE, 'src/share/opened-slide-client.ts'),
      },
      output: {
        entryFileNames: (chunk) =>
          chunk.name === 'router' || chunk.name === 'picture-client'
            ? 'assets/[name].js'
            : 'assets/[name]-[hash].js',
      },
    },
  },
  plugins: [
    barefoot({
      components: ['components'],
      templates: 'dist/components',
    }),
    {
      name: 'slide-service-styles',
      buildStart() {
        for (const file of serviceCssInputs(HERE)) this.addWatchFile(file)
      },
      async handleHotUpdate({ file, server }) {
        if (serviceCssInputs(HERE).includes(file))
          await writeServiceCss(HERE, server)
      },
    },
    // Asked for on every page of a slide, so its name changes with it and a
    // browser keeps it. The pages read the name from here.
    {
      name: 'slide-opened-slide',
      apply: 'build',
      // It is no module, for the page to wait for it, and has no scope of its own.
      renderChunk: (code, chunk) =>
        chunk.name === 'opened-slide'
          ? { code: `(()=>{${code}})()`, map: null }
          : null,
      writeBundle(_, bundle) {
        const chunk = Object.values(bundle).find(
          (file) => file.type === 'chunk' && file.name === 'opened-slide',
        )
        if (chunk?.type !== 'chunk' || chunk.imports.length > 0)
          throw new Error('opened-slide-client.ts loads another file')
        mkdirSync(resolve(HERE, 'dist'), { recursive: true })
        writeFileSync(
          resolve(HERE, 'dist/opened-slide.json'),
          JSON.stringify({ src: `/components/${chunk.fileName}` }),
        )
      },
    },
    // The static top page names the hashed client chunks, so it is written
    // after every build, `vite build --watch` included.
    {
      name: 'slide-home-ssg',
      buildStart() {
        // Article text also quotes limits and policy constants from other features.
        this.addWatchFile(resolve(HERE, 'src'))
      },
      apply: 'build',
      async closeBundle() {
        await renderHome(resolve(HERE, 'public'))
      },
    },
  ],
})
