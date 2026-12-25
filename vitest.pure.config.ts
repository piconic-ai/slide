import { resolve } from 'node:path'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  resolve: {
    alias: {
      // The source: these tests run without a build, and a part that is pure
      // draws the same from it.
      '@/components': resolve(import.meta.dirname, 'components'),
      '@/zero': resolve(import.meta.dirname, 'zero'),
    },
  },
  test: {
    maxWorkers: process.env.GITHUB_ACTIONS === 'true' ? undefined : 2,
    include: ['**/*.pure.{test,spec}.?(c|m)[jt]s?(x)'],
  },
})
