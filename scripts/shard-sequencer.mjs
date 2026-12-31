import { readFileSync } from 'node:fs'
import { relative } from 'node:path'
import { BaseSequencer } from 'vitest/node'
import { planShards, slowestFirst } from './shard-plan.mjs'

const times = JSON.parse(
  readFileSync(new URL('./shard-times.json', import.meta.url), 'utf8'),
)

/** Vitest's order, with `--shard` splitting by time (scripts/shard-plan.mjs). */
export default class ShardSequencer extends BaseSequencer {
  #path = (file) =>
    relative(this.ctx.config.root, file.moduleId).replaceAll('\\', '/')

  async shard(files) {
    const { index, count } = this.ctx.config.shard
    const plan = planShards(files.map(this.#path), times, count)
    const mine = new Set(plan[index - 1])
    return files.filter((file) => mine.has(this.#path(file)))
  }

  async sort(files) {
    const sorted = await super.sort(files)
    if (!this.ctx.config.shard) return sorted
    const order = slowestFirst(sorted.map(this.#path), times)
    const rank = new Map(order.map((path, index) => [path, index]))
    return sorted.sort(
      (a, b) => rank.get(this.#path(a)) - rank.get(this.#path(b)),
    )
  }
}
