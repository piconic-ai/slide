import { defineHandler } from '@/zero/server'
import { robotsTxt } from '../site/middleware'

// Crawlers read a 5xx robots.txt as a full disallow, so it stays up.
export const early = true

export default defineHandler((c) => robotsTxt(c, async () => {}))
